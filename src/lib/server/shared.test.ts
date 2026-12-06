import { describe, expect, it } from 'vitest';
import { assignParts, familyByGroup, purposeOf, purposeSums, settle, sharedPaid, withoutParts, type Side } from '../shared.js';
import { listExpenses, saveExpense } from './expenses.js';
import { openDb } from './db.js';
import { InputError, listPeople } from './budget.js';
import { getFrame, getSplit, listCategories, markShared, saveCategory, setCell, setSplit } from './frame.js';

const side = (personId: number, paid: number, income = 0, passed = 0): Side => ({ personId, paid, income, passed });

describe('the month settled between the two', () => {
	it('in halves: who paid less than half owes the difference', () => {
		expect(settle(side(1, 600000), side(2, 200000), { mode: 'half' })).toEqual({ total: 800000, pct: 50, shares: [400000, 400000], debtor: 2, creditor: 1, owes: 200000, passed: 0, rest: 200000 });
		expect(settle(side(1, 100000), side(2, 100000), { mode: 'half' })).toMatchObject({ debtor: null, owes: 0, rest: 0 });
		expect(settle(side(1, 0), side(2, 0), { mode: 'half' })).toMatchObject({ total: 0, debtor: null });
	});
	it('by incomes or by a percent of their own; what was already passed this month counts', () => {
		// he earns 3 of every 4: his part is 75%
		expect(settle(side(1, 200000, 1500000), side(2, 600000, 500000), { mode: 'income' })).toMatchObject({ pct: 75, shares: [600000, 200000], debtor: 1, creditor: 2, owes: 400000 });
		expect(settle(side(1, 0, 0), side(2, 100000, 0), { mode: 'income' }).pct).toBe(50);
		expect(settle(side(1, 500000), side(2, 500000), { mode: 'custom', pct: 60 })).toMatchObject({ shares: [600000, 400000], debtor: 1, owes: 100000 });
		// he already passed her 300, she gave 50 back: 250 of the 4000 is covered
		expect(settle(side(1, 200000, 1500000, 30000), side(2, 600000, 500000, 5000), { mode: 'income' })).toMatchObject({ owes: 400000, passed: 25000, rest: 375000 });
		// passed more than owed: the rest is negative — it goes back
		expect(settle(side(1, 300000, 0, 200000), side(2, 500000), { mode: 'half' })).toMatchObject({ owes: 100000, passed: 200000, rest: -100000 });
	});
});

describe('a payment made partly for someone else', () => {
	it('kept whole as the bank charged it; its parts go to whom they were for, a debt between the two is owed whole', () => {
		const { sqlite: db } = openDb(':memory:');
		const [a, b] = listPeople(db);
		const tax = saveCategory(db, { name: 'Налог' });
		const food = saveCategory(db, { name: 'Еда' });
		saveCategory(db, { id: food, shared: true });
		const M = '2026-10';
		// she pays the whole tax: 3000 of it is his, 3000 — a third person's, who has paid it back
		const id = saveExpense(db, { month: M, date: '2026-10-15', categoryId: tax, personId: b.id, amountExpr: '10000', parts: [{ forPersonId: a.id, amount: 300000 }, { other: 'Сосед', amount: 300000, returned: true }] });
		saveExpense(db, { month: M, date: '2026-10-16', categoryId: food, personId: a.id, amountExpr: '1000' });
		const spent = listExpenses(db, M);
		expect(spent.find((e) => e.id === id)!.parts).toEqual([
			{ forPersonId: a.id, other: null, amount: 300000, returned: false },
			{ forPersonId: null, other: 'Сосед', amount: 300000, returned: true }
		]);
		const { cells } = getFrame(db, M);
		// as paid: the whole on her — the table and the bank agree
		expect(cells.find((c) => c.categoryId === tax && c.personId === b.id)!.fact).toBe(1000000);
		// by whom: hers 4000, his 3000, the neighbour's 3000 outside the budget
		const p = assignParts(cells, spent);
		expect(p.cells.filter((c) => c.categoryId === tax).map((c) => [c.personId, c.fact]).sort()).toEqual([[a.id, 300000], [b.id, 400000]].sort());
		expect(p.outside).toEqual([{ categoryId: tax, payerId: b.id, other: 'Сосед', amount: 300000, returned: true }]);
		expect(p.lent.get(b.id)).toBe(300000);
		// the month settled: the family's food in halves (he paid 1000 — she owes 500), the tax part he owes whole
		const own = withoutParts(cells, spent);
		const st = settle({ personId: a.id, paid: sharedPaid(a.id, listCategories(db), own), income: 0, passed: 0, lent: 0 }, { personId: b.id, paid: sharedPaid(b.id, listCategories(db), own), income: 0, passed: 0, lent: 300000 }, { mode: 'half' });
		expect(st).toMatchObject({ debtor: a.id, creditor: b.id, owes: 250000 });
		// parts more than the payment, or for the payer — refused; the parts stay when the record is saved without them
		expect(() => saveExpense(db, { id, parts: [{ forPersonId: a.id, amount: 2000000 }] })).toThrow(InputError);
		expect(() => saveExpense(db, { id, parts: [{ forPersonId: b.id, amount: 100 }] })).toThrow(InputError);
		expect(() => saveExpense(db, { id, parts: [{ other: ' ', amount: 100 }] })).toThrow(InputError);
		saveExpense(db, { id, note: 'налог' });
		expect(listExpenses(db, M).find((e) => e.id === id)!.parts).toHaveLength(2);
		// he has put his part into the common account already: it is his by whom, but owed no more
		saveExpense(db, { id, parts: [{ forPersonId: a.id, amount: 300000, returned: true }, { other: 'Сосед', amount: 300000, returned: true }] });
		const q = assignParts(getFrame(db, M).cells, listExpenses(db, M));
		expect(q.lent.get(b.id)).toBeUndefined();
		// …and he is not someone outside the budget: only the neighbour is listed apart
		expect(q.outside.map((o) => o.other)).toEqual(['Сосед']);
		expect(q.cells.find((c) => c.categoryId === tax && c.personId === a.id)!.fact).toBe(300000);
		saveExpense(db, { id, parts: [] });
		expect(listExpenses(db, M).find((e) => e.id === id)!.parts).toBeUndefined();
	});
});

describe('shared categories', () => {
	it('a category is the family\'s by its own mark or its group\'s; the split is kept', () => {
		const { sqlite: db } = openDb(':memory:');
		const [a, b] = listPeople(db);
		const food = saveCategory(db, { isGroup: true, name: 'Еда' });
		const market = saveCategory(db, { parentId: food, name: 'Супермаркет' });
		const mine = saveCategory(db, { name: 'Моё' });
		const home = saveCategory(db, { name: 'Дом' });
		const hers = saveCategory(db, { name: 'Её' });
		saveCategory(db, { id: food, shared: true });
		saveCategory(db, { id: home, shared: true });
		const M = '2026-10';
		setCell(db, { personId: a.id, month: M, categoryId: market, factExpr: '3000' });
		setCell(db, { personId: a.id, month: M, categoryId: mine, factExpr: '500' });
		setCell(db, { personId: b.id, month: M, categoryId: home, factExpr: '1000+400' });
		setCell(db, { personId: b.id, month: M, categoryId: hers, factExpr: '700' });
		const f = getFrame(db, M);
		expect(sharedPaid(a.id, f.categories, f.cells)).toBe(300000);
		expect(sharedPaid(b.id, f.categories, f.cells)).toBe(140000);
		expect(listCategories(db).filter((c) => c.shared).map((c) => c.name)).toEqual(['Еда', 'Дом']);
		expect(getSplit(db)).toEqual({ mode: 'half' });
		setSplit(db, { mode: 'custom', pct: 62.55 });
		expect(getFrame(db, M).split).toEqual({ mode: 'custom', pct: 62.6 });
		expect(() => setSplit(db, { mode: 'custom', pct: 140 })).toThrow(InputError);
		expect(() => setSplit(db, { mode: 'thirds' })).toThrow(InputError);
	});
	it('whom a category is for — the family, one of the two, or whoever pays — and what each pays by it', () => {
		const { sqlite: db } = openDb(':memory:');
		const [a, b] = listPeople(db);
		const car = saveCategory(db, { isGroup: true, name: 'Машина' });
		const fuel = saveCategory(db, { parentId: car, name: 'Топливо' });
		const subs = saveCategory(db, { isGroup: true, name: 'Подписки' });
		const music = saveCategory(db, { parentId: subs, name: 'Музыка' });
		const gym = saveCategory(db, { parentId: subs, name: 'Спортзал' });
		const hers = saveCategory(db, { parentId: subs, name: 'Её журнал' });
		saveCategory(db, { id: car, forWhom: 'family' });
		saveCategory(db, { id: music, forWhom: 'family' });
		saveCategory(db, { id: hers, forWhom: b.id });
		const cats = listCategories(db);
		const of = (id: number) => purposeOf(cats.find((c) => c.id === id)!, cats);
		expect([fuel, music, gym, hers].map(of)).toEqual(['family', 'family', null, b.id]);
		const M = '2026-10';
		// he pays the car, the music, his gym and her journal; she pays a part of the music
		for (const [cat, sum] of [[fuel, '900'], [music, '30'], [gym, '200'], [hers, '50']] as const) setCell(db, { personId: a.id, month: M, categoryId: cat, planExpr: sum });
		setCell(db, { personId: b.id, month: M, categoryId: music, planExpr: '20' });
		const cells = getFrame(db, M).cells;
		expect(purposeSums(a.id, cats, cells, 'plan')).toEqual({ family: 93000, own: 20000, other: 5000, total: 118000 });
		expect(purposeSums(b.id, cats, cells, 'plan')).toEqual({ family: 2000, own: 0, other: 0, total: 2000 });
		expect(purposeSums(a.id, cats, cells, 'fact').total).toBe(0);
		expect(familyByGroup([a.id, b.id], cats, cells, 'plan')).toEqual([
			{ id: car, name: 'Машина', sums: [90000, 0], total: 90000 },
			{ id: subs, name: 'Подписки', sums: [3000, 2000], total: 5000 }
		]);
		// several marked at once; the family's mark takes «for a person» off
		markShared(db, [gym, hers], true);
		expect(listCategories(db).filter((c) => [gym, hers].includes(c.id)).map((c) => [c.shared, c.forPersonId])).toEqual([[true, null], [true, null]]);
		markShared(db, [gym], false);
		expect(listCategories(db).find((c) => c.id === gym)!.shared).toBe(false);
		saveCategory(db, { id: hers, forWhom: 'payer' });
		expect(listCategories(db).find((c) => c.id === hers)).toMatchObject({ shared: false, forPersonId: null });
		// a group is the family's as a whole; one of its categories may still be said to be whoever's pays it
		const now = () => listCategories(db);
		const whom = (id: number) => purposeOf(now().find((c) => c.id === id)!, now());
		const wash = saveCategory(db, { parentId: car, name: 'Мойка' });
		expect(whom(wash)).toBe('family');
		saveCategory(db, { id: wash, forWhom: 'payer' });
		expect(whom(wash)).toBe(null);
		saveCategory(db, { id: wash, forWhom: 'family' });
		// the mark taken off several at once: off a category of the family's group it does not come back from the group
		markShared(db, [wash, fuel], false);
		expect([wash, fuel].map(whom)).toEqual([null, null]);
		expect(whom(car)).toBe('family');
		// …and off a group picked with its categories — off all of them
		markShared(db, [car, fuel], true);
		markShared(db, [car, fuel, wash], false);
		expect([car, fuel].map(whom)).toEqual([null, null]);
	});
});
