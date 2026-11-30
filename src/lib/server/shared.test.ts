import { describe, expect, it } from 'vitest';
import { settle, sharedPaid, type Side } from '../shared.js';
import { openDb } from './db.js';
import { InputError, listPeople } from './budget.js';
import { getFrame, getSplit, listCategories, saveCategory, setCell, setSplit } from './frame.js';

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

describe('shared categories', () => {
	it('a category is the family\'s by its own mark or its group\'s; the split is kept', () => {
		const { sqlite: db } = openDb(':memory:');
		const [a, b] = listPeople(db);
		const food = saveCategory(db, { personId: a.id, isGroup: true, name: 'Еда' });
		const market = saveCategory(db, { personId: a.id, parentId: food, name: 'Супермаркет' });
		const mine = saveCategory(db, { personId: a.id, name: 'Моё' });
		const home = saveCategory(db, { personId: b.id, name: 'Дом' });
		const hers = saveCategory(db, { personId: b.id, name: 'Её' });
		saveCategory(db, { id: food, shared: true });
		saveCategory(db, { id: home, shared: true });
		const M = '2026-10';
		setCell(db, { month: M, categoryId: market, factExpr: '3000' });
		setCell(db, { month: M, categoryId: mine, factExpr: '500' });
		setCell(db, { month: M, categoryId: home, factExpr: '1000+400' });
		setCell(db, { month: M, categoryId: hers, factExpr: '700' });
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
});
