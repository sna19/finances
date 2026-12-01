import { describe, expect, it } from 'vitest';
import { planOrder, planTotals, sharesOf, type PlanItem } from '../plan.js';
import { InputError, listPeople } from './budget.js';
import { openDb } from './db.js';
import { saveGoal } from './goals.js';
import { addItem, deleteItem, editItem, getPlan, takeRepeating } from './plan.js';

const it0 = (over: Partial<PlanItem>): PlanItem => ({ id: 1, month: '2026-12', name: 'x', amountExpr: null, amount: 0, who: 'split', personId: null, shareExpr: null, share: null, categoryId: null, tags: [], day: null, done: false, repeat: false, goalId: null, note: null, sortOrder: 1, ...over });

describe('a planned payment and who pays it', () => {
	it('halves between the two, the odd agora to the first; one person — all of it', () => {
		expect(sharesOf(it0({ amount: 100000 }), [1, 2])).toEqual({ 1: 50000, 2: 50000 });
		expect(sharesOf(it0({ amount: 100001 }), [1, 2])).toEqual({ 1: 50001, 2: 50000 });
		expect(sharesOf(it0({ amount: 70000, who: 'person', personId: 2 }), [1, 2])).toEqual({ 1: 0, 2: 70000 });
		expect(sharesOf(it0({ amount: null }), [1, 2])).toEqual({ 1: 0, 2: 0 });
		// collected, not divided yet: nobody's
		expect(sharesOf(it0({ amount: 100000, who: 'none' }), [1, 2])).toEqual({ 1: 0, 2: 0 });
		// each takes a part: one's is typed, the other gets the rest; never more than the sum
		expect(sharesOf(it0({ amount: 100000, who: 'parts', personId: 2, share: 30000 }), [1, 2])).toEqual({ 1: 70000, 2: 30000 });
		expect(sharesOf(it0({ amount: 100000, who: 'parts', personId: 1, share: 250000 }), [1, 2])).toEqual({ 1: 100000, 2: 0 });
		expect(planTotals([it0({ amount: 100000, who: 'none' }), it0({ id: 2, amount: 40000 })], [1, 2])).toMatchObject({ total: 140000, unassigned: 100000, undivided: 1, people: [{ total: 20000 }, { total: 20000 }] });
	});
	it('what the month makes for each: all, paid and still ahead', () => {
		const t = planTotals(
			[it0({ id: 1, amount: 100000 }), it0({ id: 2, amount: 30000, who: 'person', personId: 1, done: true }), it0({ id: 3, amount: 45000, who: 'person', personId: 2 })],
			[1, 2]
		);
		expect(t).toMatchObject({ total: 175000, paid: 30000, left: 145000, unassigned: 0, undivided: 0 });
		expect(t.people[0]).toEqual({ id: 1, total: 80000, paid: 30000, left: 50000 });
		expect(t.people[1]).toEqual({ id: 2, total: 95000, paid: 0, left: 95000 });
	});
	it('the list: what is ahead first, by its day; the paid at the end', () => {
		const list = [it0({ id: 1, day: 20 }), it0({ id: 2, done: true, day: 1 }), it0({ id: 3 }), it0({ id: 4, day: 5 })];
		expect(list.sort(planOrder).map((i) => i.id)).toEqual([4, 1, 3, 2]);
	});
});

describe('the planner on the server', () => {
	const setup = () => {
		const { sqlite } = openDb(':memory:');
		const [a, b] = listPeople(sqlite).map((p) => p.id);
		return { db: sqlite, a, b };
	};
	it('a payment is added, changed, paid and removed', () => {
		const { db, a, b } = setup();
		// collected first: nobody pays it yet
		expect(addItem(db, { month: '2026-11', name: 'Сбор', expr: '10' })).toMatchObject({ who: 'none', personId: null });
		const x = addItem(db, { month: '2026-12', name: ' Уборка ', expr: '300+150', who: 'split' });
		expect(x).toMatchObject({ name: 'Уборка', amountExpr: '300+150', amount: 45000, who: 'split', personId: null, done: false });
		expect(editItem(db, x.id, { who: 'parts', personId: b, shareExpr: '100+50' })).toMatchObject({ who: 'parts', personId: b, share: 15000, shareExpr: '100+50' });
		const y = addItem(db, { month: '2026-12', name: 'Кружок', expr: '520', who: 'person', personId: b });
		expect(y).toMatchObject({ who: 'person', personId: b, amount: 52000 });
		expect(editItem(db, x.id, { who: 'person', personId: a, day: '15', repeat: true, note: ' по средам ' })).toMatchObject({ who: 'person', personId: a, day: 15, repeat: true, note: 'по средам' });
		expect(editItem(db, x.id, { who: 'split' })).toMatchObject({ who: 'split', personId: null });
		expect(editItem(db, y.id, { done: true, expr: '' })).toMatchObject({ done: true, amount: null, amountExpr: null });
		expect(getPlan(db, '2026-12').items.map((i) => i.name)).toEqual(['Уборка', 'Кружок']);
		deleteItem(db, y.id);
		expect(getPlan(db, '2026-12').items).toHaveLength(1);
		expect(getPlan(db, '2027-01').items).toEqual([]);
	});
	it('what is not a payment is refused', () => {
		const { db } = setup();
		expect(() => addItem(db, { month: '2026-12', name: '', expr: '' })).toThrow(InputError);
		expect(() => addItem(db, { month: '2026-12', name: 'x', expr: 'abc' })).toThrow(InputError);
		expect(() => addItem(db, { month: '2026-12', name: 'x', expr: '10', who: 'person', personId: 99 })).toThrow(InputError);
		expect(() => addItem(db, { month: 'december', name: 'x' })).toThrow(InputError);
		const x = addItem(db, { month: '2026-12', name: 'x', expr: '10' });
		expect(() => editItem(db, x.id, { day: 40 })).toThrow(InputError);
		expect(() => editItem(db, 999, { name: 'y' })).toThrow(InputError);
	});
	it('a future expense due in the month is offered once and comes with its sum and payer', () => {
		const { db, b } = setup();
		const g = saveGoal(db, { personId: b, name: 'Страховка', kind: 'yearly', due: '02', amountExpr: '3200' });
		expect(getPlan(db, '2026-12').goals).toEqual([]);
		expect(getPlan(db, '2027-02').goals).toEqual([{ goalId: g, name: 'Страховка', amount: 320000, personId: b }]);
		const x = addItem(db, { month: '2027-02', goalId: g });
		expect(x).toMatchObject({ name: 'Страховка', amount: 320000, who: 'person', personId: b, goalId: g });
		expect(getPlan(db, '2027-02').goals).toEqual([]);
		expect(() => addItem(db, { month: '2027-02', goalId: g })).toThrow(InputError);
	});
	it('the repeating payments of the last month that has them are taken by the next, not paid, once', () => {
		const { db, a } = setup();
		const x = addItem(db, { month: '2026-11', name: 'Уборка', expr: '450', who: 'split' });
		editItem(db, x.id, { repeat: true, day: 10, done: true });
		const y = addItem(db, { month: '2026-11', name: 'Подарок', expr: '200', who: 'person', personId: a });
		expect(y.repeat).toBe(false);
		expect(getPlan(db, '2026-12').repeat).toMatchObject({ month: '2026-11', items: [{ name: 'Уборка' }] });
		const taken = takeRepeating(db, '2026-12');
		expect(taken).toHaveLength(1);
		expect(taken[0]).toMatchObject({ name: 'Уборка', amount: 45000, who: 'split', day: 10, repeat: true, done: false, month: '2026-12' });
		expect(getPlan(db, '2026-12').repeat).toBeNull();
		expect(takeRepeating(db, '2026-12')).toEqual([]);
		// January takes December's
		expect(getPlan(db, '2027-01').repeat?.month).toBe('2026-12');
	});
	it('a tag is typed into the name, is one for the family, and goes when nothing carries it', () => {
		const { db, a } = setup();
		const x = addItem(db, { month: '2026-12', name: 'Страховка #Киа #2027', expr: '3200' });
		expect(x.name).toBe('Страховка');
		const plan = getPlan(db, '2026-12');
		expect(plan.tags.map((t) => t.name).sort()).toEqual(['2027', 'Киа']);
		expect(x.tags).toHaveLength(2);
		// the same tag in another case is the same tag
		const y = addItem(db, { month: '2026-12', name: 'Шины #киа', expr: '1800', who: 'person', personId: a });
		expect(getPlan(db, '2026-12').tags).toHaveLength(2);
		expect(y.tags).toEqual([plan.tags.find((t) => t.name === 'Киа')!.id]);
		expect(editItem(db, y.id, { tags: ['зима'] }).tags).toHaveLength(1);
		expect(() => editItem(db, y.id, { tags: ['два слова'] })).toThrow(InputError);
		deleteItem(db, x.id);
		expect(getPlan(db, '2026-12').tags.map((t) => t.name)).toEqual(['зима']);
	});
	it('an expense stands under a category; a future expense brings its category and tags', () => {
		const { db, b } = setup();
		const cat = Number(db.prepare(`insert into categories (person_id, name) values (?, 'Машина')`).run(b).lastInsertRowid);
		const g = saveGoal(db, { personId: b, name: 'Тест #шкода', kind: 'yearly', due: '03', amountExpr: '1400', categoryId: cat });
		const x = addItem(db, { month: '2027-03', goalId: g });
		expect(x).toMatchObject({ name: 'Тест', categoryId: cat, who: 'person', personId: b });
		expect(getPlan(db, '2027-03').tags.map((t) => t.name)).toEqual(['шкода']);
		expect(x.tags).toHaveLength(1);
		expect(() => addItem(db, { month: '2027-03', name: 'x', expr: '1', categoryId: 999 })).toThrow(InputError);
		expect(editItem(db, x.id, { categoryId: null }).categoryId).toBeNull();
	});
});
