import { describe, expect, it } from 'vitest';
import type Database from 'better-sqlite3';
import { openDb } from './db.js';
import { addLine, listPeople, monthLines, openMonth, setPeriod } from './budget.js';
import { saveCategory } from './frame.js';
import { listExpenses } from './expenses.js';
import { closeMonth } from './months.js';
import { answer, closing, confirmLines, linkLine, setStep, skipLine, unconfirmLine } from './closing.js';
import { stepLeft } from '../closing.js';
import { InputError } from './budget.js';

const M = '2026-11';

function setup() {
	const { sqlite: db } = openDb(':memory:');
	setPeriod(db, { day: 10, naming: 'start' });
	const [a, b] = listPeople(db);
	const c = { bills: saveCategory(db, { name: 'Коммуналка' }), ins: saveCategory(db, { name: 'Страховка' }), subs: saveCategory(db, { name: 'Подписки' }) };
	return { db, a, b, c };
}
const fact = (db: Database.Database, cat: number, pid: number, month = M) =>
	(db.prepare('select fact from category_months where category_id = ? and person_id = ? and month = ?').get(cat, pid, month) as { fact: number | null } | undefined)?.fact ?? null;

/** a statement's line already written into its month (as `write` leaves it) */
function paid(db: Database.Database, month: string, key: string, amount: number, o: { cat: number; pid: number; kind?: string; card?: string; part?: [number, number] }) {
	db.prepare('insert or ignore into imports (month, written_at) values (?, ?)').run(month, '2026-01-01');
	const imp = (db.prepare('select id from imports where month = ?').get(month) as { id: number }).id;
	const e = Number(db.prepare(`insert into expenses (month, date, category_id, person_id, amount, source, import_id) values (?, ?, ?, ?, ?, 'statement', ?)`).run(month, `${month}-15`, o.cat, o.pid, amount, imp).lastInsertRowid);
	db.prepare(
		`insert into import_rows (import_id, file, sheet, row, card, date, charged, merchant, key, amount, kind, part_n, part_of, fingerprint, expense_id) values (?, 'f', 's', 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
	).run(imp, o.card ?? '1111', `${month}-15`, `${month}-28`, key.toUpperCase(), key, amount, o.kind ?? 'regular', o.part?.[0] ?? null, o.part?.[1] ?? null, `${month}|${key}|${amount}`, e);
}

describe("the month's closing", () => {
	it('a standing order of the balance: linked once, confirmed into its category with the mark «bank», taken back', () => {
		const { db, a, c } = setup();
		const water = addLine(db, { month: M, section: 'standing', personId: a.id, label: 'Вода', expr: '120' });
		const tax = addLine(db, { month: M, section: 'standing', personId: a.id, label: 'Налог', expr: '300' });
		let cl = closing(db, M);
		expect(cl.bank.map((b) => [b.label, b.categoryId, b.expense])).toEqual([['Вода', null, null], ['Налог', null, null]]);
		expect(stepLeft(cl, 'bank')).toBe(2);
		linkLine(db, M, { id: water.id, categoryId: c.bills });
		linkLine(db, M, { id: tax.id, noLink: true });
		cl = closing(db, M);
		expect(stepLeft(cl, 'bank')).toBe(1);
		// «confirm all»: the linked ones, a sum typed here goes to the balance too
		expect(confirmLines(db, M, undefined, { [water.id]: 13550 })).toBe(1);
		expect(listExpenses(db, M)).toMatchObject([{ categoryId: c.bills, personId: a.id, amount: 13550, note: 'Вода', source: 'bank' }]);
		expect(fact(db, c.bills, a.id)).toBe(13550);
		expect(monthLines(db, M).find((l) => l.id === water.id)).toMatchObject({ amount: 13550, categoryId: c.bills });
		cl = closing(db, M);
		expect(stepLeft(cl, 'bank')).toBe(0);
		// confirmed again with another sum: the same record changes
		confirmLines(db, M, [water.id], { [water.id]: 12000 });
		expect(listExpenses(db, M)).toHaveLength(1);
		expect(fact(db, c.bills, a.id)).toBe(12000);
		unconfirmLine(db, M, water.id);
		expect(listExpenses(db, M)).toEqual([]);
		expect(fact(db, c.bills, a.id)).toBeNull();
		// the next month takes the link along
		const next = openMonth(db, '2026-12').find((l) => l.label === 'Вода')!;
		expect(next).toMatchObject({ categoryId: c.bills, amount: 12000 });
		expect(openMonth(db, '2026-12').find((l) => l.label === 'Налог')).toMatchObject({ noLink: true });
	});

	it('a standing order that did not go: skipped, then asked whether it stopped; stopped — not handed on', () => {
		const { db, a, c } = setup();
		const gym = addLine(db, { month: M, section: 'standing', personId: a.id, label: 'Спортзал', expr: '200' });
		linkLine(db, M, { id: gym.id, categoryId: c.subs });
		confirmLines(db, M, undefined, undefined);
		skipLine(db, M, gym.id, true);
		let cl = closing(db, M);
		expect(listExpenses(db, M)).toEqual([]);
		expect(cl.bank[0]).toMatchObject({ skipped: true, expense: null });
		expect(stepLeft(cl, 'bank')).toBe(0);
		expect(stepLeft(cl, 'missing')).toBe(1);
		answer(db, M, { kind: 'line', id: gym.id, value: 'stopped' });
		cl = closing(db, M);
		expect(stepLeft(cl, 'missing')).toBe(0);
		expect(openMonth(db, '2026-12').some((l) => l.label === 'Спортзал')).toBe(false);
	});

	it('a payment in parts that did not come: waited for — the deal moves a month on; closed — it will not come', () => {
		const { db, a, c } = setup();
		const ins = db.prepare(`insert into expected_payments (month, category_id, person_id, card, key, merchant, amount, part_n, part_of, part_total) values (?, ?, ?, '1111', 'sofa', 'SOFA', 10000, ?, 4, 40000)`);
		ins.run(M, c.subs, a.id, 3);
		ins.run('2026-12', c.subs, a.id, 4);
		let cl = closing(db, M);
		expect(cl.expected.map((e) => [e.merchant, e.n])).toEqual([['SOFA', 3]]);
		answer(db, M, { kind: 'expected', id: cl.expected[0].id, value: 'wait' });
		expect(db.prepare('select month, part_n as n from expected_payments order by part_n').all()).toEqual([{ month: '2026-12', n: 3 }, { month: '2027-01', n: 4 }]);
		expect(closing(db, M).expected).toEqual([]);
		const dec = closing(db, '2026-12');
		answer(db, '2026-12', { kind: 'expected', id: dec.expected[0].id, value: 'close' });
		expect(db.prepare('select status from expected_payments').all()).toEqual([{ status: 'closed' }, { status: 'closed' }]);
	});

	it('monthly payments: gone for the second month; new — twice running, or a new standing order', () => {
		const { db, a, c } = setup();
		const o = { cat: c.subs, pid: a.id };
		// a streaming service for August and September, nothing since
		paid(db, '2026-08', 'stream', 3000, o);
		paid(db, '2026-09', 'stream', 3000, o);
		// a gym since October; a standing order first seen in November; a deal in parts is not monthly
		paid(db, '2026-09', 'coffee', 1000, o);
		paid(db, '2026-10', 'gym', 15000, o);
		paid(db, M, 'gym', 15000, o);
		paid(db, M, 'electric', 40000, { ...o, kind: 'standing' });
		paid(db, '2026-10', 'sofa', 10000, { ...o, part: [1, 4] });
		paid(db, M, 'sofa', 10000, { ...o, part: [2, 4] });
		const cl = closing(db, M);
		expect(cl.missing.map((r) => r.merchant)).toEqual(['STREAM']);
		expect(cl.fresh.map((r) => r.merchant).sort()).toEqual(['ELECTRIC', 'GYM']);
		expect(stepLeft(cl, 'missing')).toBe(3);
		answer(db, M, { kind: 'missing', id: cl.missing[0].id, value: 'stopped' });
		for (const r of cl.fresh) answer(db, M, { kind: 'fresh', id: r.id, value: 'yes' });
		const after = closing(db, M);
		expect(after.data).toMatchObject({ missing: { [cl.missing[0].id]: 'stopped' }, fresh: { [cl.fresh[0].id]: 'yes' } });
		expect(stepLeft(after, 'missing')).toBe(0);
	});

	it('the step is remembered; a closed month takes no answers', () => {
		const { db, a } = setup();
		setStep(db, M, 3);
		expect(closing(db, M).step).toBe(3);
		expect(() => setStep(db, M, 9)).toThrow(InputError);
		const l = addLine(db, { month: M, section: 'standing', personId: a.id, label: 'Вода', expr: '120' });
		closeMonth(db, M);
		expect(() => skipLine(db, M, l.id, true)).toThrow(InputError);
	});
});
