import { describe, expect, it } from 'vitest';
import { cleanScenario, cutPlans, simulate, topParts } from './sim.js';

describe('the simulator', () => {
	const rows = [
		{ id: 1, groupId: 10, amount: 500000 },
		{ id: 2, groupId: 10, amount: 100000 },
		{ id: 3, groupId: null, amount: 40000 }
	];
	it('a month without a category, and with less of another', () => {
		const r = simulate(rows, { out: [1], cut: { 2: 25, 1: 50 } });
		expect(r.before).toBe(640000);
		expect(r.after).toBe(75000 + 40000);
		// left out wins over a cut; the biggest change first
		expect(r.changes).toEqual([
			{ id: 1, kind: 'out', pct: 100, less: 500000 },
			{ id: 2, kind: 'cut', pct: 25, less: 25000 }
		]);
		expect(simulate(rows, { out: [], cut: {} })).toMatchObject({ before: 640000, after: 640000, changes: [] });
	});
	it('a kept scenario is made safe', () => {
		expect(cleanScenario({ out: [1, 1, 'x', 2.5], cut: { 3: 25, 4: 0, 5: 300, x: 10 } })).toEqual({ out: [1], cut: { 3: 25 } });
		expect(cleanScenario(null)).toEqual({ out: [], cut: {} });
	});
	it('the biggest parts and the rest folded, each keeping its key', () => {
		const p = topParts([{ key: 'a', amount: 5 }, { key: 'b', amount: 50 }, { key: 'c', amount: 0 }, { key: 'd', amount: 7 }, { key: 'e', amount: 3 }], 3);
		expect(p).toEqual([{ key: 'b', amount: 50 }, { key: 'd', amount: 7 }, { key: null, amount: 8 }]);
	});
	it('the cuts give the next month a plan, person by person, rounded to ten shekels; a left out one gives none', () => {
		const cells = [
			{ categoryId: 2, personId: 1, fact: 61234 },
			{ categoryId: 2, personId: 2, fact: 10000 },
			{ categoryId: 1, personId: 1, fact: 500000 }
		];
		expect(cutPlans(cells, { out: [1], cut: { 1: 50, 2: 25 } }, [1, 2])).toEqual([
			{ categoryId: 2, personId: 1, from: 61234, plan: 46000 },
			{ categoryId: 2, personId: 2, from: 10000, plan: 8000 }
		]);
	});
});
