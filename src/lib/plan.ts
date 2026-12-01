/**
 * The month's planner (1.12.2026), apart from the database: the payments ahead in a month and who pays each —
 * halves between the two, or one of them all of it — and what that makes for each of them.
 */
export type Who = 'split' | 'person';

export interface PlanItem {
	id: number;
	month: string;
	name: string;
	amountExpr: string | null;
	amount: number | null;
	who: Who;
	/** who pays, when it is one person's */
	personId: number | null;
	day: number | null;
	done: boolean;
	repeat: boolean;
	goalId: number | null;
	note: string | null;
	sortOrder: number;
}

/**
 * What a payment asks of each person, in agorot: one person's — all of it; halves — the sum divided between the
 * people, the odd agora to the first of them, so the parts always add up to the sum.
 */
export function sharesOf(item: Pick<PlanItem, 'amount' | 'who' | 'personId'>, people: number[]): Record<number, number> {
	const out: Record<number, number> = Object.fromEntries(people.map((p) => [p, 0]));
	const a = item.amount ?? 0;
	if (item.who === 'person') {
		if (item.personId !== null && item.personId in out) out[item.personId] = a;
		return out;
	}
	if (!people.length) return out;
	const part = Math.trunc(a / people.length);
	people.forEach((p, i) => (out[p] = part + (i < Math.abs(a - part * people.length) ? Math.sign(a) : 0)));
	return out;
}

export interface PlanTotals {
	/** everything planned, what of it is paid, what is still ahead */
	total: number;
	paid: number;
	left: number;
	/** of the total: the payments divided in halves */
	shared: number;
	people: { id: number; total: number; paid: number; left: number; own: number; shared: number }[];
}

export function planTotals(items: PlanItem[], people: number[]): PlanTotals {
	const out: PlanTotals = { total: 0, paid: 0, left: 0, shared: 0, people: people.map((id) => ({ id, total: 0, paid: 0, left: 0, own: 0, shared: 0 })) };
	for (const it of items) {
		const a = it.amount ?? 0;
		out.total += a;
		if (it.done) out.paid += a;
		if (it.who === 'split') out.shared += a;
		const sh = sharesOf(it, people);
		for (const p of out.people) {
			p.total += sh[p.id];
			if (it.done) p.paid += sh[p.id];
			if (it.who === 'split') p.shared += sh[p.id];
			else p.own += sh[p.id];
		}
	}
	out.left = out.total - out.paid;
	for (const p of out.people) p.left = p.total - p.paid;
	return out;
}

/** The order of the list: what is still ahead first, by its day (the undated last), then as entered */
export function planOrder(a: PlanItem, b: PlanItem) {
	return Number(a.done) - Number(b.done) || (a.day ?? 99) - (b.day ?? 99) || a.sortOrder - b.sortOrder || a.id - b.id;
}
