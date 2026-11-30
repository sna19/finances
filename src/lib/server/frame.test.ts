import { describe, expect, it } from 'vitest';
import { frameBalance, personFrame, STARTER } from '../frame.js';
import { openDb } from './db.js';
import { addLine, InputError, listPeople } from './budget.js';
import { copyPlan, getFrame, listCategories, saveCategory, seedCategories, setCell } from './frame.js';

function setup() {
	const { sqlite: db } = openDb(':memory:');
	const [a, b] = listPeople(db);
	return { db, a, b };
}
const M = '2026-10';

describe('categories', () => {
	it('each person has a tree of their own: groups with categories, and categories outside groups', () => {
		const { db, a, b } = setup();
		const car = saveCategory(db, { personId: a.id, isGroup: true, name: 'Машина' });
		const fuel = saveCategory(db, { personId: a.id, parentId: car, name: 'Топливо' });
		const park = saveCategory(db, { personId: a.id, parentId: car, name: 'Парковка' });
		const food = saveCategory(db, { personId: b.id, name: 'Еда' });
		expect(() => saveCategory(db, { personId: b.id, parentId: car, name: 'Чужая группа' })).toThrow(InputError);
		expect(() => saveCategory(db, { personId: a.id, name: ' ' })).toThrow(InputError);
		expect(() => setCell(db, { month: M, categoryId: car, planExpr: '100' })).toThrow(InputError);
		saveCategory(db, { id: park, move: 'up' });
		const fa = personFrame(a.id, listCategories(db), []);
		expect(fa.groups.map((g) => [g.group?.name, g.rows.map((r) => r.cat.name)])).toEqual([['Машина', ['Парковка', 'Топливо']]]);
		expect(personFrame(b.id, listCategories(db), []).groups.map((g) => [g.group, g.rows.map((r) => r.cat.id)])).toEqual([[null, [food]]]);
		// moved out of the group, it stands alone after it
		saveCategory(db, { id: fuel, parentId: null });
		expect(personFrame(a.id, listCategories(db), []).groups.map((g) => g.group?.name ?? null)).toEqual(['Машина', null]);
	});

	it('the usual tree to start from, in the language of the screen; only for someone without categories', () => {
		const { db, a, b } = setup();
		expect(seedCategories(db, a.id, 'ru')).toBe(STARTER.reduce((n, g) => n + g.items.length, 0));
		seedCategories(db, b.id, 'he');
		const all = listCategories(db);
		expect(all.find((c) => c.personId === a.id && c.isGroup)!.name).toBe('Дом');
		expect(all.find((c) => c.personId === b.id && c.isGroup)!.name).toBe('משק בית');
		expect(() => seedCategories(db, a.id, 'ru')).toThrow(InputError);
	});
});

describe('the frame of a month', () => {
	it('plan and fact as typed sums; what is left, the running fact, group and person totals', () => {
		const { db, a } = setup();
		const car = saveCategory(db, { personId: a.id, isGroup: true, name: 'Машина' });
		const fuel = saveCategory(db, { personId: a.id, parentId: car, name: 'Топливо' });
		const park = saveCategory(db, { personId: a.id, parentId: car, name: 'Парковка' });
		const gifts = saveCategory(db, { personId: a.id, name: 'Подарки' });
		setCell(db, { month: M, categoryId: fuel, planExpr: '700', factExpr: '330+300' });
		setCell(db, { month: M, categoryId: park, planExpr: '100', factExpr: '57.5+141.71' });
		setCell(db, { month: M, categoryId: gifts, factExpr: '200' });
		expect(() => setCell(db, { month: M, categoryId: fuel, factExpr: 'abc' })).toThrow(InputError);
		const f = personFrame(a.id, listCategories(db), getFrame(db, M).cells);
		expect(f.groups[0]).toMatchObject({ plan: 80000, fact: 82921 });
		expect(f.groups[0].rows.map((r) => [r.cat.name, r.plan, r.fact, r.left, r.runningFact])).toEqual([['Топливо', 70000, 63000, 7000, 63000], ['Парковка', 10000, 19921, -9921, 82921]]);
		expect(f).toMatchObject({ plan: 80000, fact: 102921 });
		// against the month's balance: the income to give out, the charges to sort
		addLine(db, { month: M, personId: a.id, section: 'income', label: 'Зарплата', expr: '1000' });
		addLine(db, { month: M, personId: a.id, section: 'cards', label: 'Карта', expr: '1100' });
		const money = getFrame(db, M).money.find((m) => m.personId === a.id)!;
		expect(money).toEqual({ personId: a.id, income: 100000, received: 0, charged: 110000, settled: 0, future: 0 });
		expect(frameBalance(f, money.income, money.charged)).toEqual({ income: 100000, plan: 80000, free: 20000, fact: 102921, left: -22921, charged: 110000, unsorted: 7079 });
		// emptied: the row goes
		setCell(db, { month: M, categoryId: gifts, factExpr: '' });
		expect(getFrame(db, M).cells.map((c) => c.categoryId).sort()).toEqual([fuel, park].sort());
	});

	it('a new month takes the plan of the last one, not the fact; an archived category keeps its old months', () => {
		const { db, a } = setup();
		const fuel = saveCategory(db, { personId: a.id, name: 'Топливо' });
		const old = saveCategory(db, { personId: a.id, name: 'Старая' });
		setCell(db, { month: M, categoryId: fuel, planExpr: '600+100', factExpr: '650' });
		setCell(db, { month: M, categoryId: old, planExpr: '50', factExpr: '40' });
		saveCategory(db, { id: old, archived: true });
		expect(getFrame(db, '2026-11')).toMatchObject({ source: M, cells: [] });
		expect(copyPlan(db, '2026-11')).toBe(1);
		expect(getFrame(db, '2026-11').cells).toEqual([{ categoryId: fuel, planExpr: '600+100', plan: 70000, factExpr: null, fact: null }]);
		// a plan already typed this month is not overwritten
		setCell(db, { month: '2026-11', categoryId: fuel, planExpr: '900' });
		expect(copyPlan(db, '2026-11')).toBe(0);
		const cats = listCategories(db);
		expect(personFrame(a.id, cats, getFrame(db, M).cells).groups[0].rows.map((r) => r.cat.name)).toEqual(['Топливо', 'Старая']);
		expect(personFrame(a.id, cats, getFrame(db, '2026-11').cells).groups[0].rows.map((r) => r.cat.name)).toEqual(['Топливо']);
	});
});
