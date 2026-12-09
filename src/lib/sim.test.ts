import { describe, expect, it } from 'vitest';
import { categorySums, cleanScenario, cutPlans, factorOf, GAP, gapItems, payments, simItems, simulate, sourceOf, topParts } from './sim.js';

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

	// two cards charged to the common account; one paid a family expense from her own account
	const ME = 1, HER = 2;
	const FOOD = 5, TAX = 6, GIFT = 7, OUT = 8;
	const expenses = [
		{ id: 1, categoryId: FOOD, personId: ME, amount: 560000, date: '2026-11-12', note: null, cash: false, source: 'statement', card: '1111' },
		{ id: 2, categoryId: GIFT, personId: ME, amount: 40000, date: '2026-11-13', note: 'Подарок', cash: false, source: 'statement', card: '1111', parts: [{ forPersonId: HER, other: null, amount: 40000, returned: false }] },
		{ id: 3, categoryId: FOOD, personId: HER, amount: 400000, date: '2026-11-14', note: null, cash: false, source: 'statement', card: '2222' },
		{ id: 4, categoryId: OUT, personId: HER, amount: 100000, date: '2026-11-15', note: 'Ужин', cash: false, source: 'statement', card: '2222', parts: [{ forPersonId: ME, other: null, amount: 50000, returned: true }] },
		{ id: 5, categoryId: TAX, personId: HER, amount: 300000, date: '2026-11-20', note: 'Налог', cash: false, source: 'bank', parts: [{ forPersonId: ME, other: null, amount: 150000, returned: false }, { forPersonId: null, other: 'Третий', amount: 100000, returned: false }] },
		{ id: 6, categoryId: OUT, personId: ME, amount: 20000, date: '2026-11-21', note: null, cash: true, source: 'manual', parts: [{ forPersonId: HER, other: null, amount: 10000, returned: true }] }
	];
	const cells = [
		{ categoryId: FOOD, personId: ME, fact: 600000 },
		{ categoryId: FOOD, personId: HER, fact: 400000 }
	];
	const cards = (s: string) => s === 'card:1111' || s === 'card:2222';

	it('the month record by record: its source, and what was typed beside the records', () => {
		const items = simItems(cells, expenses);
		expect(items.map((x) => x.source)).toEqual(['card:1111', 'card:1111', 'card:2222', 'card:2222', 'bank', 'cash', 'other']);
		expect(items.at(-1)).toMatchObject({ id: null, categoryId: FOOD, personId: ME, amount: 40000 });
		expect(sourceOf({ cash: false, source: 'manual' })).toBe('other');
		// as paid — whole to the payer; by whom — the parts moved, the third person's part left out
		const all = () => true;
		const both = new Set([ME, HER]);
		expect(Object.fromEntries(categorySums(items, { mode: 'paid', on: all, people: both }))).toEqual({ [FOOD]: 1000000, [GIFT]: 40000, [OUT]: 120000, [TAX]: 300000 });
		expect(Object.fromEntries(categorySums(items, { mode: 'whom', on: all, people: new Set([ME]) }))).toEqual({ [FOOD]: 600000, [OUT]: 60000, [TAX]: 150000 });
		expect(Object.fromEntries(categorySums(items, { mode: 'paid', on: cards, people: both }))).toEqual({ [FOOD]: 960000, [GIFT]: 40000, [OUT]: 100000 });
	});

	it('who transfers how much to the common account: the parts settle it', () => {
		const items = simItems(cells, expenses);
		const p = payments(items, cards, [ME, HER]);
		// she paid the tax from her account, half of it mine: I transfer that much more; her gift from my card — she
		// transfers it; the dinner part I put in beforehand is not transferred again; the cash part paid back is gone
		expect(p.people).toEqual([
			{ personId: ME, paid: 600000, whom: 150000 + 50000 - 40000, already: 50000, transfer: 600000 + 160000 - 50000 },
			{ personId: HER, paid: 500000, whom: -160000, already: 0, transfer: 340000 }
		]);
		expect(p.paid).toBe(1100000);
		expect(p.transfer).toBe(1050000);
		expect(p.flows.map((f) => [f.id, f.from, f.to, f.amount, f.inside, f.returned])).toEqual([
			[5, HER, ME, 150000, false, false],
			[4, HER, ME, 50000, true, true],
			[2, ME, HER, 40000, true, false]
		]);
		// a month without the tax: its part moves nothing
		const without = payments(items, cards, [ME, HER], factorOf({ out: [TAX], cut: {} }));
		expect(without.people.map((x) => x.transfer)).toEqual([600000 + 10000 - 50000, 500000 - 10000]);
		// food cut by half: the cards' charges are less
		expect(payments(items, cards, [ME, HER], factorOf({ out: [], cut: { [FOOD]: 50 } })).paid).toBe(1100000 - 480000);
	});
});

describe('the cards as their statements charge them', () => {
	const it0 = (id: number, source: string, amount: number, personId = 1) => ({ id, categoryId: 10, personId, source, amount, date: '2026-01-05', note: null, parts: [] });
	it('a card whose records fall short of its bill gets the difference as «not yet sorted»; one that matches — nothing', () => {
		const items = [it0(1, 'card:1111', 40000), it0(2, 'card:1111', 10000), it0(3, 'card:2222', 30000, 2), it0(4, 'bank', 5000)];
		const gaps = gapItems(items, [
			{ card: '1111', personId: 1, bill: 54130 },
			{ card: '2222', personId: 2, bill: 30000 },
			{ card: '3333', personId: 2, bill: 7000 }
		]);
		expect(gaps).toEqual([
			{ id: null, categoryId: GAP, personId: 1, source: 'card:1111', amount: 4130, date: null, note: null, parts: [] },
			{ id: null, categoryId: GAP, personId: 2, source: 'card:3333', amount: 7000, date: null, note: null, parts: [] }
		]);
		// taken with the records, each card's sum is its bill, and the transfers follow it
		const all = [...items, ...gaps];
		const on = (s: string) => s.startsWith('card:');
		const sums = categorySums(all, { mode: 'paid', on, people: new Set([1, 2]) });
		expect((sums.get(10) ?? 0) + (sums.get(GAP) ?? 0)).toBe(54130 + 30000 + 7000);
		expect(payments(all, on, [1, 2]).people.map((p) => p.transfer)).toEqual([54130, 37000]);
	});
	it('records above the bill (a record of another statement, an edit) give a negative difference', () => {
		expect(gapItems([it0(1, 'card:1111', 60000)], [{ card: '1111', personId: 1, bill: 55000 }])[0].amount).toBe(-5000);
	});
});

