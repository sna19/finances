import { describe, expect, it } from 'vitest';
import { categorySums, withoutParts, cleanScenario, cutPlans, factorOf, GAP, gapItems, itemShare, PLAN, payments, planItems, simItems, simulate, sourceOf, topParts } from './sim.js';

describe('the simulator', () => {
	const rows = [
		{ id: 1, groupId: 10, amount: 500000 },
		{ id: 2, groupId: 10, amount: 100000 },
		{ id: 3, groupId: null, amount: 40000 }
	];
	it('a month without a category, and with less of another', () => {
		const r = simulate(rows, { out: [1], cut: { 2: 25, 1: 50 }, drop: [] });
		expect(r.before).toBe(640000);
		expect(r.after).toBe(75000 + 40000);
		// left out wins over a cut; the biggest change first
		expect(r.changes).toEqual([
			{ id: 1, kind: 'out', pct: 100, less: 500000 },
			{ id: 2, kind: 'cut', pct: 25, less: 25000 }
		]);
		expect(simulate(rows, { out: [], cut: {}, drop: [] })).toMatchObject({ before: 640000, after: 640000, changes: [] });
	});
	it('a kept scenario is made safe', () => {
		expect(cleanScenario({ out: [1, 1, 'x', 2.5], cut: { 3: 25, 4: 0, 5: 300, x: 10 }, drop: ['e1', 'e1', 3], noPart: ['e1#0', 'e1#0', 7], noIncome: [4, 4, 'x', 1.5] })).toEqual({ out: [1], cut: { 3: 25 }, drop: ['e1'], noPart: ['e1#0'], noIncome: [4] });
		expect(cleanScenario(null)).toEqual({ out: [], cut: {}, drop: [], noPart: [], noIncome: [] });
	});
	it('single expenses left out: a category cut is a share of what is left of it', () => {
		const r = simulate([{ id: 1, groupId: null, amount: 100000, kept: 60000 }, { id: 2, groupId: null, amount: 50000, kept: 10000 }], { out: [2], cut: { 1: 50 }, drop: ['e9'] });
		expect(r.before).toBe(150000);
		expect(r.after).toBe(30000);
		expect(r.changes).toEqual([
			{ id: 1, kind: 'cut', pct: 50, less: 30000 },
			{ id: 2, kind: 'out', pct: 100, less: 10000 }
		]);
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
		expect(cutPlans(cells, { out: [1], cut: { 1: 50, 2: 25 }, drop: [] }, [1, 2])).toEqual([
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
		expect(items.at(-1)).toMatchObject({ key: `h${FOOD}:${ME}`, id: null, categoryId: FOOD, personId: ME, amount: 40000 });
		expect(items[0].key).toBe('e1');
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
			{ personId: ME, paid: 600000, whom: 150000 + 50000 - 40000, already: 50000, reserve: 0, transfer: 600000 + 160000 - 50000 },
			{ personId: HER, paid: 500000, whom: -160000, already: 0, reserve: 0, transfer: 340000 }
		]);
		// money she already set aside on the common account: she transfers that much less, the scenario does not touch it
		const kept = payments(items, cards, [ME, HER], factorOf({ out: [FOOD], cut: {} }), true, { [HER]: 100000 });
		expect(kept.people.find((x) => x.personId === HER)).toMatchObject({ reserve: 100000, transfer: 500000 - 400000 - 160000 - 100000 });
		expect(kept.transfer).toBe(kept.paid - 50000 - 100000);
		expect(p.paid).toBe(1100000);
		expect(p.transfer).toBe(1050000);
		expect(p.flows.map((f) => [f.id, f.from, f.to, f.amount, f.inside, f.returned])).toEqual([
			[5, HER, ME, 150000, false, false],
			[4, HER, ME, 50000, true, true],
			[2, ME, HER, 40000, true, false]
		]);
		// a month without the tax: its part moves nothing
		const without = payments(items, cards, [ME, HER], factorOf({ out: [TAX], cut: {} }));
		// the parts of other sources not taken: only what the cards taken hold
		expect(payments(items, cards, [ME, HER], undefined, false).people.map((x) => x.transfer)).toEqual([600000 + 50000 - 40000 - 50000, 500000 - 50000 + 40000]);
		expect(without.people.map((x) => x.transfer)).toEqual([600000 + 10000 - 50000, 500000 - 10000]);
		// food cut by half: the cards' charges are less
		expect(payments(items, cards, [ME, HER], factorOf({ out: [], cut: { [FOOD]: 50 } })).paid).toBe(1100000 - 480000);
	});

	it('a part between the two switched off: the expense stays whole on the payer, the transfers and categories move', () => {
		const items = simItems(cells, expenses);
		const p = payments(items, cards, [ME, HER]);
		const tax = p.flows.find((f) => f.id === 5)!;
		expect(tax.key).toBe('e5#0');
		const off = withoutParts(items, new Set([tax.key]));
		expect(withoutParts(items, new Set())).toBe(items);
		const q = payments(off, cards, [ME, HER]);
		// without the tax's half I transfer 150000 less, she — 150000 more; the sum to the account does not change
		expect(q.people.map((x) => x.transfer)).toEqual([p.people[0].transfer - 150000, p.people[1].transfer + 150000]);
		expect(q.transfer).toBe(p.transfer);
		expect(q.flows.map((f) => f.id)).toEqual([4, 2]);
		// by whom: the tax is hers whole
		const whom = (x: typeof items) => Object.fromEntries(categorySums(x, { mode: 'whom', on: () => true, people: new Set([ME]) }));
		expect(whom(off)[TAX]).toBeUndefined();
		expect(whom(items)[TAX]).toBe(150000);
		// all off: each transfers only their own cards, less what is already on the account
		const none = payments(withoutParts(items, new Set(p.flows.map((f) => f.key))), cards, [ME, HER]);
		expect(none.people.map((x) => x.transfer)).toEqual([600000, 500000]);
	});

	it('the parts of other sources go into their categories: one person\'s categories add up to what they transfer', () => {
		const items = simItems(cells, expenses);
		const p = payments(items, cards, [ME, HER]);
		for (const who of [ME, HER]) {
			const sums = categorySums(items, { mode: 'whom', on: cards, people: new Set([who]), outside: true });
			const total = [...sums.values()].reduce((n, v) => n + v, 0);
			const me = p.people.find((x) => x.personId === who)!;
			expect(total, `person ${who}`).toBe(me.transfer + me.already);
		}
		// her half of the tax paid from her account is mine here, and less of hers; without the option — nothing
		expect(categorySums(items, { mode: 'whom', on: cards, people: new Set([ME]), outside: true }).get(TAX)).toBe(150000);
		expect(categorySums(items, { mode: 'whom', on: cards, people: new Set([HER]), outside: true }).get(TAX)).toBe(-150000);
		expect(categorySums(items, { mode: 'whom', on: cards, people: new Set([ME]) }).get(TAX)).toBeUndefined();
		// as paid nothing moves; together the two cancel out
		expect(categorySums(items, { mode: 'paid', on: cards, people: new Set([ME]), outside: true }).get(TAX)).toBeUndefined();
		expect(categorySums(items, { mode: 'whom', on: cards, people: new Set([ME, HER]), outside: true }).get(TAX) ?? 0).toBe(0);
		// one item's share of what is shown
		expect(itemShare(items[4], { mode: 'whom', on: cards, people: new Set([ME]), outside: true })).toBe(150000);
	});

	it('the plan as a source: whole, or what it still expects beyond the fact; a cell switched off gives none', () => {
		const cs = [
			{ categoryId: FOOD, personId: ME, plan: 700000, fact: 600000 },
			{ categoryId: TAX, personId: HER, plan: 300000, fact: null },
			{ categoryId: OUT, personId: ME, plan: 50000, fact: 80000 },
			{ categoryId: GIFT, personId: HER, plan: 90000, fact: null, off: true }
		];
		expect(planItems(cs, 'fact')).toEqual([]);
		expect(planItems(cs, 'plan').map((x) => [x.key, x.source, x.amount])).toEqual([[`p${FOOD}:${ME}`, PLAN, 700000], [`p${TAX}:${HER}`, PLAN, 300000], [`p${OUT}:${ME}`, PLAN, 50000]]);
		expect(planItems(cs, 'both').map((x) => [x.categoryId, x.amount])).toEqual([[FOOD, 100000], [TAX, 300000]]);
	});
});

describe('the cards as their statements charge them', () => {
	const it0 = (id: number, source: string, amount: number, personId = 1) => ({ key: `e${id}`, id, categoryId: 10, personId, source, amount, date: '2026-01-05', note: null, parts: [] });
	it('a card whose records fall short of its bill gets the difference as «not yet sorted»; one that matches — nothing', () => {
		const items = [it0(1, 'card:1111', 40000), it0(2, 'card:1111', 10000), it0(3, 'card:2222', 30000, 2), it0(4, 'bank', 5000)];
		const gaps = gapItems(items, [
			{ card: '1111', personId: 1, bill: 54130 },
			{ card: '2222', personId: 2, bill: 30000 },
			{ card: '3333', personId: 2, bill: 7000 }
		]);
		expect(gaps).toEqual([
			{ key: 'g1111', id: null, categoryId: GAP, personId: 1, source: 'card:1111', amount: 4130, date: null, note: null, parts: [] },
			{ key: 'g3333', id: null, categoryId: GAP, personId: 2, source: 'card:3333', amount: 7000, date: null, note: null, parts: [] }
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


describe('searches kept under a name', () => {
	it('are made safe, and know when the screen is as they keep it', async () => {
		const { cleanView, cleanViews, sameView } = await import('./sim.js');
		const v = cleanView({ id: 'abc1', name: '  На общий счёт ', off: ['bank', 'cash', 'bank', 5], outside: true, mode: 'whom', cardMode: 'x', data: 'both', view: 2, out: [7], cut: { 3: 25 }, drop: ['e1'] })!;
		expect(v).toEqual({ id: 'abc1', name: 'На общий счёт', off: ['bank', 'cash'], outside: true, mode: 'whom', cardMode: 'bill', data: 'both', view: 2, out: [7], cut: { 3: 25 } });
		expect(cleanView({ name: ' ' })).toBeNull();
		expect(cleanView({ name: 'x', id: '<b>' })!.id).toMatch(/^[a-z0-9]+$/);
		expect(cleanViews([{ name: 'a' }, null, { name: '' }, 'x'])).toHaveLength(1);
		expect(cleanViews('x')).toEqual([]);
		const { id: _i, name: _n, ...now } = v;
		expect(sameView(v, { ...now, off: ['cash', 'bank'] })).toBe(true);
		expect(sameView(v, { ...now, view: 'all' })).toBe(false);
		expect(sameView(v, { ...now, cut: { 3: 10 } })).toBe(false);
	});
});

describe('the searches on the server', () => {
	it('one list for the family, kept clean', async () => {
		const { openDb } = await import('./server/db.js');
		const { listViews, saveViews } = await import('./server/simViews.js');
		const { sqlite: db } = openDb(':memory:');
		expect(listViews(db)).toEqual([]);
		saveViews(db, [{ id: 'a1', name: 'Перевод', off: ['bank'] }, { name: '' }]);
		expect(listViews(db).map((v) => [v.id, v.name, v.off, v.mode])).toEqual([['a1', 'Перевод', ['bank'], 'paid']]);
		saveViews(db, []);
		expect(listViews(db)).toEqual([]);
	});
});
