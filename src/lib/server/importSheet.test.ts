import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { openDb } from './db.js';
import { listPeople, monthLines, savePerson } from './budget.js';
import { applySeed } from './seed.js';
import { listCategories, monthCells } from './frame.js';
import { listGoals } from './goals.js';
import { listTrips } from './trips.js';
import { applyImport, dropCopies, parseWorkbook } from './importSheet.js';
import { readXlsx, type XSheet } from './xlsx.js';

/** a sheet from «A1: value» pairs; a value starting with «=» is a formula with its cached value after «|» */
function sheet(name: string, cells: Record<string, string | number>): XSheet {
	const map = new Map();
	for (const [ref, raw] of Object.entries(cells)) {
		if (typeof raw === 'string' && raw.startsWith('=')) {
			const [f, v] = raw.slice(1).split('|');
			map.set(ref, { f, v: v === undefined ? null : Number(v) });
		} else map.set(ref, { v: raw, f: null });
	}
	return { name, hidden: false, cells: map };
}

const newMonth = (name: string, fuel: string) =>
	sheet(name, {
		B5: 'מאזן', B6: 'כראישי אשראי', B7: 'Карта один', C7: '=-(1000+500)|-1500', D7: '=C7|-1500', B8: 'Карта два', C8: -200,
		B9: 'בנק', B10: 'Аренда', C10: -4000, B11: 'הכנסות', B12: 'Зарплата', C12: 9000,
		B14: 'לפי סוגי הוצאות',
		A15: 'רכב', B15: 'Топливо', C15: 700, E15: `=${fuel}|${eval(fuel)}`, A16: `=SUM(E15:E16)|${eval(fuel) + 150}`, B16: 'Парковка', C16: 100, E16: 150,
		A17: 'אוכל', B17: 'Супермаркет', C17: '=1500+500|2000', E17: 2100.5, A18: '=SUM(E17:E18)|2100.5', B18: 'Пусто', C18: 0,
		B20: 'לפי אירועים', B21: 'Событие', C21: 999
	});

describe('reading the spreadsheet', () => {
	it('an .xlsx gives its sheets with values and formulas', () => {
		const xml = (s: string) => strToU8(`<?xml version="1.0"?>${s}`);
		const file = zipSync({
			'xl/workbook.xml': xml('<workbook xmlns:r="x"><sheets><sheet name="10-2026" sheetId="1" r:id="rId1"/><sheet name="Old &amp; hidden" sheetId="2" state="hidden" r:id="rId2"/></sheets></workbook>'),
			'xl/_rels/workbook.xml.rels': xml('<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="worksheets/sheet2.xml"/></Relationships>'),
			'xl/sharedStrings.xml': xml('<sst><si><t>Топливо</t></si><si><r><t>два </t></r><r><t>куска</t></r></si></sst>'),
			'xl/worksheets/sheet1.xml': xml('<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1"><f>330+300</f><v>630</v></c><c r="C1" t="s"><v>1</v></c><c r="D1" t="inlineStr"><is><t>в ячейке</t></is></c><c r="E1" s="3"/></row></sheetData></worksheet>'),
			'xl/worksheets/sheet2.xml': xml('<worksheet><sheetData/></worksheet>')
		});
		const [a, b] = readXlsx(file);
		expect(a).toMatchObject({ name: '10-2026', hidden: false });
		expect(Object.fromEntries(a.cells)).toEqual({ A1: { v: 'Топливо', f: null }, B1: { v: 630, f: '330+300' }, C1: { v: 'два куска', f: null }, D1: { v: 'в ячейке', f: null } });
		expect(b).toMatchObject({ name: 'Old & hidden', hidden: true });
	});

	it('a month of the new layout: the balance by sections, categories by the sheet\'s own group sums', () => {
		const p = parseWorkbook([newMonth('10-2026', '330+300'), sheet('Сводка', { A1: 'x' }), sheet('03-2019', { B5: 'что-то' }), sheet('Copy of 01-2023', {})]);
		expect(p.skipped).toEqual([{ sheet: '03-2019', reason: 'old' }, { sheet: 'Copy of 01-2023', reason: 'copy' }]);
		expect(p.months).toHaveLength(1);
		const m = p.months[0];
		expect(m).toMatchObject({ month: '2026-10', format: 'new', second: null, warnings: [] });
		expect(m.main!.lines).toEqual([
			{ section: 'cards', label: 'Карта один', amount: 150000, expr: '1000+500' },
			{ section: 'cards', label: 'Карта два', amount: 20000, expr: '200' },
			{ section: 'bank', label: 'Аренда', amount: 400000, expr: '4000' },
			{ section: 'income', label: 'Зарплата', amount: 900000, expr: '9000' }
		]);
		// «Пусто» has neither plan nor fact: not carried; the events block below is not categories
		expect(m.main!.cats).toEqual([
			{ group: 'רכב', name: 'Топливо', plan: 70000, planExpr: '700', fact: 63000, factExpr: '330+300' },
			{ group: 'רכב', name: 'Парковка', plan: 10000, planExpr: '100', fact: 15000, factExpr: '150' },
			{ group: 'אוכל', name: 'Супермаркет', plan: 200000, planExpr: '1500+500', fact: 210050, factExpr: '2100.5' }
		]);
	});

	it('the middle layout, the second person beside and in a sheet of their own; a copied month loses its facts', () => {
		const middle = sheet('12-2022', {
			B19: 'פירוט הוצאות', A20: '=SUM(E20:E21)|650', B20: 'Топливо', C20: 600, E20: '=SUM(Q20:AAT20)|500', Q20: 200, S20: 300,
			A21: 'תחבורה', B21: 'Парковка', C21: 0, E21: 150, G30: 'לבטל'
		});
		const beside = newMonth('11-2026', '100+50');
		Object.entries({ I5: 'מאזן שני', J6: 'כראישי אשראי', J7: 'Её карта', L7: -700, M7: '=L7|-700', J8: 'הכנסות', J9: 'Её зарплата', L9: 5000, A30: 'כרטיס', B30: 'Магазин', C30: 52, E30: 'Еда', B31: 'Кафе', C31: 26.5, E31: 'Еда', B32: 'Салон', C32: 200, E32: 'Красота' }).forEach(([k, v]) =>
			beside.cells.set(k, typeof v === 'string' && v.startsWith('=') ? { f: v.slice(1).split('|')[0], v: Number(v.split('|')[1]) } : { v, f: null })
		);
		const own = newMonth('Она 09-2026', '10+20');
		const copy = newMonth('12-2026', '100+50');
		const p = parseWorkbook([middle, beside, own, copy]);
		// taken alone, December is a month like any other; among the others it is a copy of November
		expect(p.months[0].main!.lines).toHaveLength(4);
		dropCopies(p.months);
		expect(p.months.map((m) => [m.month, m.format, !!m.main, !!m.second])).toEqual([['2026-12', 'new', true, false], ['2026-11', 'new', true, true], ['2026-09', 'new', false, true], ['2022-12', 'middle', true, false]]);
		expect(p.months[3].main!.cats).toEqual([
			{ group: 'תחבורה', name: 'Топливо', plan: 60000, planExpr: '600', fact: 50000, factExpr: '200+300' },
			{ group: 'תחבורה', name: 'Парковка', plan: null, planExpr: null, fact: 15000, factExpr: '150' }
		]);
		const nov = p.months[1];
		expect(nov.second!.lines).toEqual([{ section: 'cards', label: 'Её карта', amount: 70000, expr: '700' }, { section: 'income', label: 'Её зарплата', amount: 500000, expr: '5000' }]);
		expect(nov.second!.cats).toEqual([
			{ group: null, name: 'Еда', plan: null, planExpr: null, fact: 7850, factExpr: '52+26.5' },
			{ group: null, name: 'Красота', plan: null, planExpr: null, fact: 20000, factExpr: '200' }
		]);
		// December repeats November to the agora: a sheet copied and never filled
		expect(p.months[0].warnings).toEqual(['copy:main:cats:2026-11', 'copy:main:lines:2026-11']);
		expect(p.months[0].main).toMatchObject({ lines: [], cats: [{ name: 'Топливо', plan: 70000, fact: null }, { name: 'Парковка', fact: null }, { name: 'Супермаркет', fact: null }] });

		const { sqlite: db } = openDb(':memory:');
		const [a, b] = listPeople(db);
		expect(applyImport(db, p, a.id, b.id)).toEqual({ months: 4, categories: 10, cells: 13, lines: 10, goals: 0, trips: 0, kept: 0, copies: 0 });
		// a second time nothing doubles: every person's month already has its numbers
		expect(applyImport(db, p, a.id, b.id)).toMatchObject({ months: 0, cells: 0, lines: 0 });
		const cats = listCategories(db);
		// the tree follows the latest month; what only old months have goes to the archive but keeps its numbers
		expect(cats.filter((c) => c.personId === a.id && !c.archived).map((c) => c.name)).toEqual(['רכב', 'Топливо', 'Парковка', 'אוכל', 'Супермаркет']);
		expect(cats.filter((c) => c.personId === a.id && c.archived).map((c) => c.name)).toEqual(['תחבורה', 'Топливо', 'Парковка']);
		expect(monthCells(db, '2022-12')).toHaveLength(2);
		expect(monthLines(db, '2026-11').filter((l) => l.personId === b.id).map((l) => [l.section, l.label, l.amount, l.carry])).toEqual([['cards', 'Её карта', 70000, 'label'], ['income', 'Её зарплата', 500000, 'label']]);
	});

	it('the sheet of future expenses gives yearly goals, once', () => {
		const fut = sheet('עתידי', { A2: 'שנתי', A6: 'ינואר', A7: 'פברואר', B8: 'Страховка машины', C8: 6000, A9: 'מרץ', B11: 'День рождения', C11: '=500+500|1000', B12: 'Без суммы', A14: 'דצמבר', B15: 'Подарки', C15: 800, C17: '=SUM(C4:C16)|7800', D17: 'סה״כ' });
		const p = parseWorkbook([fut]);
		expect(p.future).toEqual([
			{ due: '02', name: 'Страховка машины', amount: 600000, expr: '6000' },
			{ due: '03', name: 'День рождения', amount: 100000, expr: '500+500' },
			{ due: '12', name: 'Подарки', amount: 80000, expr: '800' }
		]);
		const { sqlite: db } = openDb(':memory:');
		const [a, b] = listPeople(db);
		expect(applyImport(db, p, a.id, b.id).goals).toBe(3);
		expect(applyImport(db, p, a.id, b.id).goals).toBe(0);
		expect(listGoals(db).map((g) => [g.personId, g.name, g.kind, g.due, g.amount])).toEqual([[a.id, 'Страховка машины', 'yearly', '02', 600000], [a.id, 'День рождения', 'yearly', '03', 100000], [a.id, 'Подарки', 'yearly', '12', 80000]]);
	});

	it('money passed between the two stands on the sheet twice and becomes one transfer; the latest cards become accounts', () => {
		const m = newMonth('10-2026', '1+2');
		// he pays her 3000 (his «other», her income of the same sum); her 50 to him is too small to pair
		Object.entries({ B9: 'אחרות', B10: 'Ей на налог', C10: -3000, B11: 'הכנסות', B12: 'Зарплата', C12: 9000, B13: 'Мелочь', C13: 50, I5: 'מאזן שני', J6: 'כראישי אשראי', J7: 'Её карта', L7: -700, J8: 'אחרות', J9: 'Ему мелочь', L9: -50, J10: 'הכנסות', J11: 'Её зарплата', L11: 5000, J12: 'От него на налог', L12: 3000 }).forEach(([k, v]) => m.cells.set(k, { v, f: null }));
		const p = parseWorkbook([m]);
		expect(p.months[0].main!.lines.map((l) => [l.label, l.section, !!l.transfer])).toEqual([['Карта один', 'cards', false], ['Карта два', 'cards', false], ['Ей на налог', 'other', true], ['Зарплата', 'income', false], ['Мелочь', 'income', false]]);
		expect(p.months[0].second!.lines.map((l) => l.label)).toEqual(['Её карта', 'Ему мелочь', 'Её зарплата']);
		const { sqlite: db } = openDb(':memory:');
		const [a, b] = listPeople(db);
		applyImport(db, p, a.id, b.id);
		const lines = monthLines(db, '2026-10');
		expect(lines.find((l) => l.label === 'Ей на налог')).toMatchObject({ personId: a.id, transferTo: b.id, amount: 300000 });
		const accounts = db.prepare('select person_id as p, name, kind from accounts order by id').all();
		expect(accounts).toEqual([{ p: a.id, name: 'Карта один', kind: 'card' }, { p: a.id, name: 'Карта два', kind: 'card' }, { p: b.id, name: 'Её карта', kind: 'card' }]);
		expect(lines.filter((l) => l.section === 'cards').every((l) => l.accountId !== null)).toBe(true);
	});

	it('the sheet of trips: a trip a row, an article a column, the second person\'s row under it', () => {
		const tr = sheet('תיירות', {
			A1: 'EURO', B1: 3.5, M2: 'טיסות', N2: 'בית מלון', O2: 'רכב',
			A3: 46260, B3: 'Италия', C3: 9999, M3: 7000, N3: '=1000+(500*B1)|2750', O3: 1500.5, AA3: 100, AB3: 50,
			N4: 600,
			A5: 4.23, B5: 'Лондон', C5: 12000,
			A7: 'Older', A8: 43574, B8: 'Без статей', C8: 1531, B9: 'Без даты', C9: 500
		});
		const p = parseWorkbook([tr]);
		expect(p.tripRate).toBe(3.5);
		expect(p.trips).toEqual([
			{ name: 'Италия', month: '2026-08', items: [
				{ article: 'טיסות', second: false, amount: 700000 }, { article: 'בית מלון', second: false, amount: 275000 }, { article: 'רכב', second: false, amount: 150050 }, { article: '…', second: false, amount: 15000 },
				{ article: 'בית מלון', second: true, amount: 60000 }
			] },
			{ name: 'Лондон', month: '2023-04', items: [{ article: 'סה״כ', second: false, amount: 1200000 }] },
			{ name: 'Без статей', month: '2019-04', items: [{ article: 'סה״כ', second: false, amount: 153100 }] }
		]);
		const { sqlite: db } = openDb(':memory:');
		const [a, b] = listPeople(db);
		expect(applyImport(db, p, a.id, b.id).trips).toBe(3);
		expect(applyImport(db, p, a.id, b.id).trips).toBe(0);
		const list = listTrips(db);
		expect(list.trips.map((t) => [t.name, t.month, t.rate, t.fact, t.paid[a.id], t.paid[b.id]])).toEqual([['Италия', '2026-08', 3.5, 1200050, 1140050, 60000], ['Лондон', '2023-04', 3.5, 1200000, 1200000, 0], ['Без статей', '2019-04', 3.5, 153100, 153100, 0]]);
	});

	it('a seed carries over the sheets named, to the person its hints name, and twice changes nothing', () => {
		const { sqlite: db } = openDb(':memory:');
		const [a, b] = listPeople(db);
		savePerson(db, a.id, { name: 'Вторая' });
		savePerson(db, b.id, { name: 'Первый Главный' });
		const sheets = [newMonth('10-2026', '1+2'), newMonth('09-2026', '5+5'), sheet('עתידי', { A7: 'פברואר', B8: 'Страховка', C8: 100 })];
		const conf = { file: 'x.xlsx', sheets: ['10-2026'], mainNameHints: ['главн'] };
		expect(applySeed(db, sheets, conf)).toMatchObject({ months: 1, lines: 4, goals: 0, trips: 0, kept: 0 });
		expect(monthLines(db, '2026-10').every((l) => l.personId === b.id)).toBe(true);
		expect(monthLines(db, '2026-09')).toEqual([]);
		expect(applySeed(db, sheets, conf)).toMatchObject({ months: 0, lines: 0, kept: 2 });
		// without a hint that fits — the first person; the future expenses only when asked for
		expect(applySeed(db, sheets, { file: 'x.xlsx', sheets: ['09-2026'], mainNameHints: ['никто'], withFuture: true })).toMatchObject({ months: 1, goals: 1 });
		expect(monthLines(db, '2026-09').every((l) => l.personId === a.id)).toBe(true);
	});

	it('a month taken alone first, then all of them: the older sheet with the same facts is a copy and brings no facts', () => {
		const { sqlite: db } = openDb(':memory:');
		const [a, b] = listPeople(db);
		// July and October carry the same purchases to the agora; October is taken first, alone
		const sheets = [newMonth('10-2026', '100+50'), newMonth('07-2026', '100+50'), newMonth('06-2026', '70')];
		expect(applySeed(db, sheets, { file: 'x', sheets: ['10-2026'] })).toMatchObject({ months: 1, cells: 3, copies: 0 });
		// now everything: among the sheets July is the earliest of the two, but October already holds these facts
		expect(applySeed(db, sheets, { file: 'x', sheets: '*' })).toMatchObject({ months: 2, copies: 1, kept: 1 });
		const fact = (m: string) => monthCells(db, m).reduce((s, c) => s + (c.fact ?? 0), 0);
		expect([fact('2026-10'), fact('2026-07'), fact('2026-06')]).toEqual([240050, 0, 232050]);
		// July keeps its plan
		expect(monthCells(db, '2026-07').reduce((s, c) => s + (c.plan ?? 0), 0)).toBe(280000);
		void [a, b];
	});
});

