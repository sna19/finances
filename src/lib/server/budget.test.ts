import { describe, expect, it } from 'vitest';
import { familyBalance, personBalance, withoutTransfers } from '../balance.js';
import { evalAmount, fmt, isSum, addMonths } from '../money.js';
import { openDb } from './db.js';
import { addLine, deleteLine, editLine, getMonth, InputError, listAccounts, listPeople, openMonth, saveAccount, savePerson } from './budget.js';

describe('a typed amount', () => {
	it('a number or a sum, as in the spreadsheet; agorot kept whole', () => {
		expect(evalAmount('100.25+200.5')).toBe(30075);
		expect(evalAmount('=10.05+20,5+(2.5*3)')).toBe(3805);
		expect(evalAmount(' 1 200 ₪')).toBe(120000);
		expect(evalAmount('−50')).toBe(-5000);
		expect(evalAmount('(900-400)*2')).toBe(100000);
		expect(evalAmount('')).toBeNull();
		expect(evalAmount('12+')).toBeNull();
		expect(evalAmount('alert(1)')).toBeNull();
		expect(evalAmount('1/0')).toBeNull();
		expect(isSum('330+300')).toBe(true);
		expect(isSum('-630')).toBe(false);
		expect(fmt(123456)).toMatch(/1.234,56/);
		expect(fmt(-500000)).toMatch(/^−5.000$/);
		expect(addMonths('2026-12', 1)).toBe('2027-01');
		expect(addMonths('2026-01', -1)).toBe('2025-12');
	});
});

function setup() {
	const { sqlite: db } = openDb(':memory:');
	const [a, b] = listPeople(db);
	return { db, a, b };
}

describe('the balance of a month', () => {
	it('two people from the start; names, colours, cards and accounts are set', () => {
		const { db, a, b } = setup();
		savePerson(db, a.id, { name: 'Первый', color: 'teal' });
		expect(() => savePerson(db, a.id, { color: 'red' })).toThrow(InputError);
		const card = saveAccount(db, { personId: a.id, kind: 'card', name: 'Виза' });
		saveAccount(db, { personId: b.id, kind: 'bank', name: 'Банк' });
		saveAccount(db, { id: card, name: 'Виза семейная', joint: true });
		expect(listAccounts(db).map((x) => [x.name, x.kind, x.joint])).toEqual([['Виза семейная', 'card', true], ['Банк', 'bank', false]]);
		saveAccount(db, { id: card, archived: true });
		expect(listAccounts(db)).toHaveLength(1);
		expect(listPeople(db)[0]).toMatchObject({ name: 'Первый', color: 'teal' });
	});

	it('each with a running total; money passed between them leaves the family total alone', () => {
		const { db, a, b } = setup();
		const m = '2026-10';
		const add = (personId: number, section: string, label: string, expr: string, more = {}) => addLine(db, { month: m, personId, section, label, expr, ...more });
		add(a.id, 'cards', 'Виза', '2000');
		add(a.id, 'cards', 'Семейная', '10000.5');
		add(a.id, 'other', 'Налог', '3000', { transferTo: b.id });
		add(a.id, 'income', 'Зарплата', '12000.25');
		add(b.id, 'cards', 'Виза', '15000');
		add(b.id, 'income', 'Зарплата', '7000+6000');
		const lines = getMonth(db, m).lines;
		const pa = personBalance(a.id, lines);
		const pb = personBalance(b.id, lines);
		expect(pa).toMatchObject({ spent: 1500050, income: 1200025, passed: 300000, received: 0, balance: -300025 });
		expect(pa.sections.find((s) => s.section === 'cards')!.rows.map((r) => r.running)).toEqual([-200000, -1200050]);
		// the tax he passed stands in her income, marked as his line
		expect(pb.sections.find((s) => s.section === 'income')!.rows.map((r) => [r.line.label, r.mirror, r.value])).toEqual([['Зарплата', false, 1300000], ['Налог', true, 300000]]);
		expect(pb).toMatchObject({ spent: 1500000, income: 1600000, received: 300000, balance: 100000 });
		const f = familyBalance([pa, pb]);
		expect(f).toMatchObject({ inside: 300000, spent: 2700050, income: 2500025, balance: -200025 });
		expect(f.balance).toBe(pa.balance + pb.balance);
		// without the transfers: each one's own money, the family the same
		const own = withoutTransfers(lines);
		const oa = personBalance(a.id, own);
		const ob = personBalance(b.id, own);
		expect(oa).toMatchObject({ spent: 1200050, passed: 0, balance: -25 });
		expect(ob).toMatchObject({ income: 1300000, received: 0, balance: -200000 });
		expect(familyBalance([oa, ob])).toMatchObject({ inside: 0, balance: f.balance });
		expect(() => editLine(db, lines[0].id, { expr: 'abc' })).toThrow(InputError);
		expect(() => editLine(db, lines[0].id, { transferTo: a.id })).toThrow(InputError);
		deleteLine(db, lines[0].id);
		expect(getMonth(db, m).lines).toHaveLength(5);
	});

	it('a new month takes the structure: standing orders with sums, cards and incomes empty, one-offs not at all', () => {
		const { db, a, b } = setup();
		const card = saveAccount(db, { personId: a.id, kind: 'card', name: 'Виза' });
		saveAccount(db, { personId: b.id, kind: 'bank', name: 'Банк' });
		const first = openMonth(db, '2026-10');
		expect(first.map((l) => [l.section, l.label, l.accountId === card])).toEqual([['cards', 'Виза', true], ['start', 'Банк', false]]);
		editLine(db, first[0].id, { expr: '2500' });
		addLine(db, { month: '2026-10', personId: b.id, section: 'standing', label: 'Ваад', expr: '350' });
		addLine(db, { month: '2026-10', personId: b.id, section: 'other', label: 'Операция', expr: '5000' });
		addLine(db, { month: '2026-10', personId: a.id, section: 'income', label: 'Зарплата', expr: '9000' });
		saveAccount(db, { personId: b.id, kind: 'card', name: 'Новая карта' });
		const next = openMonth(db, '2026-11');
		expect(next.map((l) => [l.label, l.amount])).toEqual([['Виза', null], ['Банк', null], ['Ваад', 35000], ['Зарплата', null], ['Новая карта', null]]);
		// opened again: nothing doubles
		expect(openMonth(db, '2026-11')).toHaveLength(5);
		expect(getMonth(db, '2026-12')).toMatchObject({ months: ['2026-10', '2026-11'], source: '2026-11', lines: [] });
	});
});
