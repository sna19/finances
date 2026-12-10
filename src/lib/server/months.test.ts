import { describe, expect, it } from 'vitest';
import { monthReview, phaseOf } from '../month.js';
import { openDb } from './db.js';
import { InputError, listPeople } from './budget.js';
import { deleteExpense, listExpenses, saveExpense } from './expenses.js';
import { getFrame, listCategories, mergeCategories, saveCategory, setCell } from './frame.js';
import { approvePlan, closeMonth, guardMonth, monthPad, monthReserves, monthState, reopenMonth, setMonthNote, setMonthPad, setMonthReserves, unapprovePlan } from './months.js';

function setup() {
	const { sqlite: db } = openDb(':memory:');
	const [a, b] = listPeople(db);
	const food = saveCategory(db, { name: 'Еда' });
	const fuel = saveCategory(db, { name: 'Топливо' });
	return { db, a, b, food, fuel };
}
const M = '2026-10';
const cell = (db: Parameters<typeof getFrame>[0], cat: number, pid: number) => getFrame(db, M).cells.find((c) => c.categoryId === cat && c.personId === pid);

describe('the month\'s journal', () => {
	it('a record adds to its category\'s fact; the cell always holds the whole — the records and what is typed without one', () => {
		const { db, a, food, fuel } = setup();
		setCell(db, { month: M, categoryId: food, personId: a.id, planExpr: '1000', factExpr: '300' });
		const id = saveExpense(db, { month: M, date: '2026-10-12', categoryId: food, personId: a.id, amountExpr: '40+10', note: 'рынок', cash: true });
		expect(listExpenses(db, M)).toEqual([{ id, month: M, date: '2026-10-12', categoryId: food, personId: a.id, amountExpr: '40+10', amount: 5000, note: 'рынок', cash: true, source: 'manual' }]);
		expect(cell(db, food, a.id)).toMatchObject({ fact: 35000, factExpr: '300', plan: 100000 });
		// typed into the cell — the whole: 400 with 50 in records leaves 350 without one
		setCell(db, { month: M, categoryId: food, personId: a.id, factExpr: '400' });
		expect(cell(db, food, a.id)).toMatchObject({ fact: 40000, factExpr: '350' });
		// less than the records say cannot be the whole
		expect(() => setCell(db, { month: M, categoryId: food, personId: a.id, factExpr: '20' })).toThrow(InputError);
		// emptied — the records stay
		setCell(db, { month: M, categoryId: food, personId: a.id, factExpr: '' });
		expect(cell(db, food, a.id)).toMatchObject({ fact: 5000, factExpr: null });
		// a record of a category that has no cell yet makes one; moved to another category it leaves the first
		const id2 = saveExpense(db, { month: M, date: '2026-10-13', categoryId: fuel, personId: a.id, amountExpr: '200' });
		expect(cell(db, fuel, a.id)).toMatchObject({ fact: 20000, plan: null });
		saveExpense(db, { id: id2, categoryId: food });
		expect(cell(db, fuel, a.id)).toBeUndefined();
		expect(cell(db, food, a.id)!.fact).toBe(25000);
		// the tick «paid» does not add the plan on top of what the records say
		setCell(db, { month: M, categoryId: food, personId: a.id, paid: true });
		expect(cell(db, food, a.id)).toMatchObject({ fact: 25000, paid: true });
		deleteExpense(db, id);
		deleteExpense(db, id2);
		expect(cell(db, food, a.id)).toMatchObject({ fact: null, plan: 100000 });
		expect(() => saveExpense(db, { month: M, date: '2026-10-12', categoryId: food, personId: a.id, amountExpr: 'x' })).toThrow(InputError);
		expect(() => saveExpense(db, { month: M, date: 'вчера', categoryId: food, personId: a.id, amountExpr: '5' })).toThrow(InputError);
	});

	it('records follow a merged category, and the whole stays the sum of both', () => {
		const { db, a, food } = setup();
		const twin = saveCategory(db, { name: 'Продукты' });
		setCell(db, { month: M, categoryId: food, personId: a.id, factExpr: '100' });
		saveExpense(db, { month: M, date: '2026-10-12', categoryId: food, personId: a.id, amountExpr: '50' });
		saveExpense(db, { month: M, date: '2026-10-14', categoryId: twin, personId: a.id, amountExpr: '30' });
		setCell(db, { month: M, categoryId: twin, personId: a.id, factExpr: '70' });
		mergeCategories(db, twin, food);
		expect(listExpenses(db, M).map((e) => e.categoryId)).toEqual([food, food]);
		expect(cell(db, food, a.id)).toMatchObject({ fact: 22000, factExpr: '100+40' });
		expect(listCategories(db).some((c) => c.id === twin)).toBe(false);
	});
});

describe('the month\'s phases', () => {
	it('an approved plan is changed only on purpose, and every cell remembers what was approved', () => {
		const { db, a, b, food, fuel } = setup();
		expect(() => approvePlan(db, M)).toThrow(InputError);
		setCell(db, { month: M, categoryId: food, personId: a.id, planExpr: '1000' });
		setCell(db, { month: M, categoryId: fuel, personId: a.id, planExpr: '400', off: true });
		expect(phaseOf(monthState(db, M))).toBe('plan');
		approvePlan(db, M);
		expect(phaseOf(monthState(db, M))).toBe('run');
		expect(getFrame(db, M).cells.map((c) => [c.categoryId, c.plan0])).toEqual([[food, 100000], [fuel, 0]]);
		// the plan is shut; the fact, the tick and the journal are not
		expect(() => guardMonth(db, { action: 'cell', month: M, planExpr: '1200' })).toThrow(InputError);
		expect(() => guardMonth(db, { action: 'cell', month: M, off: false })).toThrow(InputError);
		expect(() => guardMonth(db, { action: 'copyPlan', month: M })).toThrow(InputError);
		expect(() => guardMonth(db, { action: 'half', month: M })).toThrow(InputError);
		guardMonth(db, { action: 'cell', month: M, factExpr: '50' });
		guardMonth(db, { action: 'cell', month: M, paid: true });
		guardMonth(db, { action: 'category', month: M });
		// opened on purpose: the change is made, what was approved stays
		guardMonth(db, { action: 'cell', month: M, planExpr: '1200', planOpen: true });
		setCell(db, { month: M, categoryId: food, personId: a.id, planExpr: '1200' });
		setCell(db, { month: M, categoryId: food, personId: b.id, planExpr: '100' });
		setCell(db, { month: M, categoryId: food, personId: a.id, factExpr: '1300' });
		const f = getFrame(db, M);
		expect(f.cells.find((c) => c.categoryId === food && c.personId === a.id)).toMatchObject({ plan: 120000, plan0: 100000 });
		const r = monthReview(f.categories, f.cells, [a.id, b.id], true);
		expect([r.plan0, r.plan, r.fact]).toEqual([100000, 130000, 130000]);
		expect(r.changed.map((x) => [x.id, x.plan0, x.plan])).toEqual([[food, 100000, 130000]]);
		// a cell emptied after the approval still remembers it
		setCell(db, { month: M, categoryId: food, personId: a.id, planExpr: '', factExpr: '' });
		expect(getFrame(db, M).cells.find((c) => c.categoryId === food && c.personId === a.id)).toMatchObject({ plan: null, fact: null, plan0: 100000 });
		// approved by mistake
		unapprovePlan(db, M);
		expect(getFrame(db, M).cells.every((c) => c.plan0 === undefined)).toBe(true);
		expect(phaseOf(monthState(db, M))).toBe('plan');
	});

	it('a closed month takes nothing until it is opened; its conclusions are read when the next one is planned', () => {
		const { db, a, food } = setup();
		setCell(db, { month: M, categoryId: food, personId: a.id, planExpr: '1000', factExpr: '900' });
		const id = saveExpense(db, { month: M, date: '2026-10-12', categoryId: food, personId: a.id, amountExpr: '50' });
		closeMonth(db, M, '  меньше ресторанов  ');
		expect(monthState(db, M)).toMatchObject({ note: 'меньше ресторанов' });
		expect(phaseOf(monthState(db, M))).toBe('closed');
		expect(() => guardMonth(db, { action: 'cell', month: M, factExpr: '5' })).toThrow(InputError);
		expect(() => guardMonth(db, { action: 'cell', month: M, planExpr: '5', planOpen: true })).toThrow(InputError);
		expect(() => saveExpense(db, { month: M, date: '2026-10-20', categoryId: food, personId: a.id, amountExpr: '5' })).toThrow(InputError);
		expect(() => saveExpense(db, { id, amountExpr: '60' })).toThrow(InputError);
		expect(() => deleteExpense(db, id)).toThrow(InputError);
		expect(() => approvePlan(db, M)).toThrow(InputError);
		expect(getFrame(db, '2026-11').prevNote).toEqual({ month: M, note: 'меньше ресторанов' });
		expect(getFrame(db, M).state.closedAt).not.toBeNull();
		// the conclusions may be rewritten of a closed month too
		setMonthNote(db, M, 'и такси');
		expect(monthState(db, M).note).toBe('и такси');
		reopenMonth(db, M);
		guardMonth(db, { action: 'cell', month: M, factExpr: '5' });
		deleteExpense(db, id);
		expect(listExpenses(db, M)).toEqual([]);
	});

	it('the month looked back at: over the plan, spent less, not paid yet', () => {
		const { db, a, b, food, fuel } = setup();
		const rent = saveCategory(db, { name: 'Аренда' });
		const gift = saveCategory(db, { name: 'Подарок' });
		setCell(db, { month: M, categoryId: food, personId: a.id, planExpr: '1000', factExpr: '1250' });
		setCell(db, { month: M, categoryId: fuel, personId: a.id, planExpr: '400', factExpr: '300' });
		setCell(db, { month: M, categoryId: rent, personId: b.id, planExpr: '3000' });
		setCell(db, { month: M, categoryId: gift, personId: b.id, factExpr: '200' });
		const f = getFrame(db, M);
		const r = monthReview(f.categories, f.cells, [a.id, b.id], false);
		expect([r.plan, r.plan0, r.fact]).toEqual([440000, 440000, 175000]);
		expect(r.over.map((x) => [x.name, x.fact - x.plan])).toEqual([['Еда', 25000], ['Подарок', 20000]]);
		expect(r.saved.map((x) => [x.name, x.plan - x.fact])).toEqual([['Топливо', 10000]]);
		expect(r.unpaid.map((x) => [x.name, x.unpaid])).toEqual([['Аренда', 300000]]);
		expect(r.changed).toEqual([]);
		// of one person only
		expect(monthReview(f.categories, f.cells, [b.id], false).over.map((x) => x.name)).toEqual(['Подарок']);
	});
});

describe("the month's notepad", () => {
	it('keeps formatted words of its own, cleaned, in a closed month too; an empty one is nothing', () => {
		const { db } = setup();
		expect(monthPad(db, M)).toBeNull();
		closeMonth(db, M, 'итог');
		expect(setMonthPad(db, M, '<p>Карта <b>1+2</b> = 3</p><script>x</script><img src=x onerror=y>')).toBe('<p>Карта <b>1+2</b> = 3</p>x');
		expect(monthPad(db, M)).toBe('<p>Карта <b>1+2</b> = 3</p>x');
		expect(monthState(db, M)).toMatchObject({ note: 'итог' });
		// a page of reckonings is longer than a note
		const long = `<p>${'1+2=3 '.repeat(3000)}</p>`;
		expect(setMonthPad(db, M, long)).toBe(long);
		expect(setMonthPad(db, M, '<p><br></p>')).toBeNull();
		expect(monthPad(db, '2026-11')).toBeNull();
		expect(() => setMonthPad(db, 'x', 'a')).toThrow(InputError);
	});
});

describe('the sums already on the common account', () => {
	it('none by default; kept cleaned for the month, an unknown person dropped', () => {
		const { db } = setup();
		expect(monthReserves(db, M)).toEqual([]);
		const person = (db.prepare('select id from people limit 1').get() as { id: number }).id;
		const kept = setMonthReserves(db, M, [
			{ id: 'a1', personId: person, amount: 50000.4, note: '  остаток с прошлого месяца  ' },
			{ personId: 999, amount: 100, note: 'x' },
			{ personId: person, amount: -5, note: 'минус' },
			{ personId: person, amount: 20000 }
		]);
		expect(kept).toHaveLength(2);
		expect(kept[0]).toEqual({ id: 'a1', personId: person, amount: 50000, note: 'остаток с прошлого месяца' });
		expect(kept[1]).toMatchObject({ personId: person, amount: 20000, note: '' });
		expect(monthReserves(db, M)).toEqual(kept);
		expect(monthReserves(db, '2026-11')).toEqual([]);
		expect(setMonthReserves(db, M, [])).toEqual([]);
		expect(monthReserves(db, M)).toEqual([]);
		expect(() => setMonthReserves(db, 'x', [])).toThrow(InputError);
	});
});
