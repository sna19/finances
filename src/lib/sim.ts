/**
 * The simulator (the owner 6.12.2026: «понять, как складывались расходы — без налогов, без тех или иных категорий
 * или групп, какие суммы получались… для понимания и симуляции, а также для формирования следующего месяца»): a
 * month's expenses by category, some left out to see the month without them, some cut by a share to see what a
 * smaller month would be. Nothing here changes the month: the scenario is kept on the device, and only what the
 * owner confirms goes into the next month's plan.
 */

export interface Scenario {
	/** the categories left out of the picture (a tax, a one-time purchase): the month «without» them */
	out: number[];
	/** a category cut by a share, in percent: the month «with less» of it */
	cut: Record<number, number>;
}
export const CUTS = [0, 10, 25, 50] as const;
export const emptyScenario = (): Scenario => ({ out: [], cut: {} });

/** a scenario as kept, made safe: known shapes only, cuts between 1 and 100 */
export function cleanScenario(raw: unknown): Scenario {
	const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
	const out = Array.isArray(r.out) ? [...new Set(r.out.filter((x): x is number => Number.isInteger(x)))] : [];
	const cut: Record<number, number> = {};
	if (r.cut && typeof r.cut === 'object')
		for (const [k, v] of Object.entries(r.cut as Record<string, unknown>)) if (Number.isInteger(Number(k)) && typeof v === 'number' && v > 0 && v <= 100) cut[Number(k)] = Math.round(v);
	return { out, cut };
}

export interface SimRow {
	id: number;
	/** its group, or null for one outside any group */
	groupId: number | null;
	amount: number;
}
export interface SimChange {
	id: number;
	kind: 'out' | 'cut';
	pct: number;
	/** how much less the month is for it */
	less: number;
}
export interface SimResult {
	/** every category's sum as it is, and in the scenario */
	before: number;
	after: number;
	rows: (SimRow & { after: number })[];
	/** what changed, the biggest first */
	changes: SimChange[];
}

export function simulate(rows: SimRow[], sc: Scenario): SimResult {
	const out = new Set(sc.out);
	const res = rows.map((r) => {
		const pct = out.has(r.id) ? 100 : (sc.cut[r.id] ?? 0);
		return { ...r, after: pct ? Math.round((r.amount * (100 - pct)) / 100) : r.amount, pct };
	});
	const changes: SimChange[] = res
		.filter((r) => r.pct && r.amount !== r.after)
		.map((r) => ({ id: r.id, kind: out.has(r.id) ? ('out' as const) : ('cut' as const), pct: r.pct, less: r.amount - r.after }))
		.sort((a, b) => b.less - a.less);
	return {
		before: rows.reduce((n, r) => n + r.amount, 0),
		after: res.reduce((n, r) => n + r.after, 0),
		rows: res.map(({ pct: _p, ...r }) => r),
		changes
	};
}

/**
 * The parts of a whole for a segmented bar: the biggest `max − 1` as they are, the rest folded into one «other»
 * (key null). Each part keeps its key, so its colour follows the thing and not its place.
 */
export function topParts<K>(parts: { key: K; amount: number }[], max = 6): { key: K | null; amount: number }[] {
	const pos = parts.filter((p) => p.amount > 0).sort((a, b) => b.amount - a.amount);
	if (pos.length <= max) return pos;
	const head = pos.slice(0, max - 1);
	return [...head, { key: null, amount: pos.slice(max - 1).reduce((n, p) => n + p.amount, 0) }];
}

/**
 * The cuts made a plan for the next month: each person's sum of the category this month less its share, rounded to
 * ten shekels. A category left out is not a plan of zero — it is only out of the picture — so it gives nothing.
 */
export function cutPlans(cells: { categoryId: number; personId: number; fact: number | null }[], sc: Scenario, people: number[]): { categoryId: number; personId: number; from: number; plan: number }[] {
	const out = new Set(sc.out);
	const res: { categoryId: number; personId: number; from: number; plan: number }[] = [];
	for (const [k, pct] of Object.entries(sc.cut)) {
		const id = Number(k);
		if (out.has(id) || !pct) continue;
		for (const pid of people) {
			const from = cells.filter((c) => c.categoryId === id && c.personId === pid).reduce((n, c) => n + (c.fact ?? 0), 0);
			if (from <= 0) continue;
			res.push({ categoryId: id, personId: pid, from, plan: Math.round((from * (100 - pct)) / 100 / 1000) * 1000 });
		}
	}
	return res;
}
