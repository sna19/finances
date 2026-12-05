import { describe, expect, it } from 'vitest';
import { ahead, goalsTotal, monthsBetween, nextDue, planOf, type Goal } from '../goals.js';
import { openDb } from './db.js';
import { InputError, listPeople } from './budget.js';
import { contributeMonth, deleteGoal, listGoals, orderGoals, payGoal, saveGoal } from './goals.js';

const g = (over: Partial<Goal>): Goal => ({ id: 1, personId: 1, name: 'x', kind: 'yearly', due: '02', amountExpr: null, amount: 600000, savedExpr: null, saved: 0, savedMonth: null, paidThrough: null, note: null, sortOrder: 1, done: false, ...over });
const NOW = '2026-11';

describe('a future expense', () => {
	it('when it is due next: a yearly one — its first occurrence ahead that is not paid', () => {
		expect(monthsBetween('2026-11', '2027-02')).toBe(3);
		expect(nextDue(g({ due: '02' }), NOW)).toBe('2027-02');
		expect(nextDue(g({ due: '11' }), NOW)).toBe('2026-11');
		expect(nextDue(g({ due: '12' }), NOW)).toBe('2026-12');
		expect(nextDue(g({ due: '11', paidThrough: '2026-11' }), NOW)).toBe('2027-11');
		expect(nextDue(g({ kind: 'once', due: '2027-06' }), NOW)).toBe('2027-06');
	});
	it('equal contributions from now to the month before it is due', () => {
		// 6000 in February, three months to save: November, December, January
		expect(planOf(g({}), NOW)).toMatchObject({ due: '2027-02', monthsLeft: 3, need: 600000, now: 200000, monthly: 200000, savedThisMonth: false });
		// November's part is set aside: two months left for the rest
		expect(planOf(g({ saved: 200000, savedMonth: NOW }), NOW)).toMatchObject({ need: 400000, now: 0, monthly: 200000, savedThisMonth: true });
		// rounded up to a whole shekel, never more than is needed
		expect(planOf(g({ amount: 100000 }), NOW)).toMatchObject({ now: 33400, monthly: 33400 });
		// due this month: all of the rest now; saved in full: nothing
		expect(planOf(g({ due: '11', saved: 100000 }), NOW)).toMatchObject({ monthsLeft: 0, need: 500000, now: 500000, monthly: 0 });
		expect(planOf(g({ saved: 700000 }), NOW)).toMatchObject({ need: 0, now: 0, monthly: 0 });
		// a one-off that is overdue is needed now
		expect(planOf(g({ kind: 'once', due: '2026-09' }), NOW)).toMatchObject({ monthsLeft: -2, now: 600000 });
	});
	it('the year ahead month by month, and the totals', () => {
		const list = [g({ id: 1, due: '02' }), g({ id: 2, due: '11', amount: 100000 }), g({ id: 3, kind: 'once', due: '2026-09', amount: 50000 }), g({ id: 4, kind: 'once', due: '2028-06', amount: 900000 }), g({ id: 5, done: true })];
		const a = ahead(list, NOW);
		expect(a).toHaveLength(12);
		expect(a.map((m) => [m.month, m.items.map((p) => p.goal.id), m.total]).filter((m) => (m[2] as number) > 0)).toEqual([['2026-11', [2, 3], 150000], ['2027-02', [1], 600000]]);
		// 2000 for February, 1000 and 500 due now, 9000 in 19 months
		expect(goalsTotal(list, NOW)).toEqual({ now: 200000 + 100000 + 50000 + 47400, saved: 0, year: 750000, average: 62500, savedThisMonth: false, count: 4 });
	});
});

describe('goals in the database', () => {
	it('saved, changed, set aside by the month, paid', () => {
		const { sqlite: db } = openDb(':memory:');
		const [a, b] = listPeople(db);
		expect(() => saveGoal(db, { personId: a.id, name: 'Страховка', kind: 'yearly', due: '2027-02', amountExpr: '6000' })).toThrow(InputError);
		expect(() => saveGoal(db, { personId: a.id, name: 'Страховка', kind: 'yearly', due: '02', amountExpr: '' })).toThrow(InputError);
		const ins = saveGoal(db, { personId: a.id, name: 'Страховка', kind: 'yearly', due: '02', amountExpr: '5000+1000' });
		const pc = saveGoal(db, { personId: b.id, name: 'Компьютер', kind: 'once', due: '2027-01', amountExpr: '3000', savedExpr: '1000' });
		expect(listGoals(db).map((x) => [x.name, x.kind, x.due, x.amount, x.amountExpr, x.saved])).toEqual([['Страховка', 'yearly', '02', 600000, '5000+1000', 0], ['Компьютер', 'once', '2027-01', 300000, '3000', 100000]]);
		saveGoal(db, { id: pc, name: 'Ноутбук' });
		// one tap for the month: each goal's part is added, and a second tap adds nothing
		expect(contributeMonth(db, NOW, a.id)).toBe(1);
		expect(contributeMonth(db, NOW)).toBe(1);
		expect(contributeMonth(db, NOW)).toBe(0);
		expect(listGoals(db).map((x) => [x.name, x.saved, x.savedMonth])).toEqual([['Страховка', 200000, NOW], ['Ноутбук', 200000, NOW]]);
		// paid: the yearly one moves a year on and keeps what is over, the one-off closes
		saveGoal(db, { id: ins, savedExpr: '6500' });
		payGoal(db, ins, '2027-02');
		payGoal(db, pc, '2027-01');
		expect(listGoals(db).map((x) => [x.name, x.saved, x.paidThrough])).toEqual([['Страховка', 50000, '2027-02']]);
		expect(nextDue(listGoals(db)[0], '2027-02')).toBe('2028-02');
		expect(listGoals(db, true)).toHaveLength(2);
		deleteGoal(db, ins);
		expect(listGoals(db)).toEqual([]);
	});
});

describe('an expense without a date', () => {
	it('asks for nothing a month and stands outside the months ahead', () => {
		const wish = g({ id: 9, kind: 'someday', due: '', amount: 400000, saved: 100000 });
		expect(nextDue(wish, NOW)).toBe('');
		expect(planOf(wish, NOW)).toMatchObject({ due: '', need: 300000, now: 0, monthly: 0, savedThisMonth: false });
		const list = [g({ id: 1, due: '02' }), wish];
		expect(ahead(list, NOW).flatMap((m) => m.items.map((p) => p.goal.id))).toEqual([1]);
		expect(goalsTotal(list, NOW)).toMatchObject({ now: 200000, year: 600000, count: 1 });
	});
	it('is saved with no month, ordered by importance, given a month, and closed when paid', () => {
		const { sqlite: db } = openDb(':memory:');
		const [a] = listPeople(db);
		const sofa = saveGoal(db, { personId: a.id, name: 'Диван', kind: 'someday', amountExpr: '4000' });
		const bike = saveGoal(db, { personId: a.id, name: 'Велосипед', kind: 'someday', due: '2027-03', amountExpr: '2500' });
		const lamp = saveGoal(db, { personId: a.id, name: 'Лампа', kind: 'someday', amountExpr: '300' });
		const names = () => listGoals(db).filter((x) => x.kind === 'someday').map((x) => x.name);
		expect(listGoals(db).map((x) => [x.name, x.kind, x.due])).toEqual([['Диван', 'someday', ''], ['Велосипед', 'someday', ''], ['Лампа', 'someday', '']]);
		// the month's one tap passes them by
		expect(contributeMonth(db, NOW)).toBe(0);
		// dragged: the lamp is the most wanted now
		orderGoals(db, [lamp, sofa, bike]);
		expect(names()).toEqual(['Лампа', 'Диван', 'Велосипед']);
		expect(() => orderGoals(db, [lamp, 999])).toThrow(InputError);
		// given a month it becomes a one-off of that month — a month must be named
		expect(() => saveGoal(db, { id: sofa, kind: 'once' })).toThrow(InputError);
		saveGoal(db, { id: sofa, kind: 'once', due: '2027-04' });
		expect(listGoals(db).find((x) => x.id === sofa)).toMatchObject({ kind: 'once', due: '2027-04' });
		expect(names()).toEqual(['Лампа', 'Велосипед']);
		// and back: the month is dropped
		saveGoal(db, { id: sofa, kind: 'someday' });
		expect(listGoals(db).find((x) => x.id === sofa)).toMatchObject({ kind: 'someday', due: '' });
		// bought: closed like a one-off
		payGoal(db, lamp, NOW);
		expect(names()).toEqual(['Диван', 'Велосипед']);
	});
});
