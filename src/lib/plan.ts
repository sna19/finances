/**
 * The month's planner, apart from the database. A month is planned in two steps (owner 2.12.2026: «нужно собрать
 * сначала расходы, а потом разделить оплату на двоих; каждый возьмёт свою часть»): the expenses are collected, each
 * with nobody to pay it yet; then each is divided — halves, all of it to one, or a part to each — and what each
 * took is their part of the month.
 */
export type Who = 'none' | 'split' | 'person' | 'parts';

export interface PlanItem {
	id: number;
	month: string;
	name: string;
	amountExpr: string | null;
	amount: number | null;
	who: Who;
	/** person: who pays it all; parts: whose part `share` is */
	personId: number | null;
	shareExpr: string | null;
	share: number | null;
	categoryId: number | null;
	day: number | null;
	done: boolean;
	repeat: boolean;
	/** a repeating one: once in so many months (1 — every month) */
	every: number;
	goalId: number | null;
	note: string | null;
	sortOrder: number;
	tags: number[];
}

/**
 * What a payment asks of each person, in agorot. Not divided yet — nothing of anybody. One person's — all of it.
 * Halves — the sum between the people, the odd agora to the first. Parts — one takes the part typed (never more
 * than the sum), the other the rest. The parts always add up to the sum.
 */
export function sharesOf(item: Pick<PlanItem, 'amount' | 'who' | 'personId' | 'share'>, people: number[]): Record<number, number> {
	const out: Record<number, number> = Object.fromEntries(people.map((p) => [p, 0]));
	const a = item.amount ?? 0;
	if (item.who === 'none' || !people.length) return out;
	if (item.who === 'person') {
		if (item.personId !== null && item.personId in out) out[item.personId] = a;
		return out;
	}
	if (item.who === 'parts' && item.personId !== null && item.personId in out && people.length === 2) {
		const mine = Math.max(0, Math.min(a, item.share ?? 0));
		out[item.personId] = mine;
		out[people.find((p) => p !== item.personId)!] = a - mine;
		return out;
	}
	const part = Math.trunc(a / people.length);
	people.forEach((p, i) => (out[p] = part + (i < Math.abs(a - part * people.length) ? Math.sign(a) : 0)));
	return out;
}

export interface PlanTotals {
	/** everything collected, what of it is paid, what is still ahead */
	total: number;
	paid: number;
	left: number;
	/** collected and not divided yet: nobody's part */
	unassigned: number;
	undivided: number;
	people: { id: number; total: number; paid: number; left: number }[];
}

export function planTotals(items: PlanItem[], people: number[]): PlanTotals {
	const out: PlanTotals = { total: 0, paid: 0, left: 0, unassigned: 0, undivided: 0, people: people.map((id) => ({ id, total: 0, paid: 0, left: 0 })) };
	for (const it of items) {
		const a = it.amount ?? 0;
		out.total += a;
		if (it.done) out.paid += a;
		if (it.who === 'none') {
			out.unassigned += a;
			out.undivided++;
		}
		const sh = sharesOf(it, people);
		for (const p of out.people) {
			p.total += sh[p.id];
			if (it.done) p.paid += sh[p.id];
		}
	}
	out.left = out.total - out.paid;
	for (const p of out.people) p.left = p.total - p.paid;
	return out;
}

/**
 * How the list can be put in order (owner 2.12.2026: «перетаскивать — ручная сортировка, а можно и по суммам или
 * другим метрикам»): by hand — as dragged; by sum — the largest first; by day; by name; by who pays — the undivided
 * first. In every order but the manual one what is paid goes to the end.
 */
export const SORTS = ['manual', 'amount', 'day', 'name', 'who'] as const;
export type Sort = (typeof SORTS)[number];
const whoRank = (i: PlanItem) => (i.who === 'none' ? 0 : i.who === 'split' ? 1 : i.who === 'parts' ? 2 : 3 + (i.personId ?? 0));
export function planSort(mode: Sort, locale = 'ru'): (a: PlanItem, b: PlanItem) => number {
	const entered = (a: PlanItem, b: PlanItem) => a.sortOrder - b.sortOrder || a.id - b.id;
	if (mode === 'manual') return entered;
	const by: Record<Exclude<Sort, 'manual'>, (a: PlanItem, b: PlanItem) => number> = {
		amount: (a, b) => (b.amount ?? 0) - (a.amount ?? 0),
		day: (a, b) => (a.day ?? 99) - (b.day ?? 99),
		name: (a, b) => a.name.localeCompare(b.name, locale),
		who: (a, b) => whoRank(a) - whoRank(b) || (b.amount ?? 0) - (a.amount ?? 0)
	};
	return (a, b) => Number(a.done) - Number(b.done) || by[mode](a, b) || entered(a, b);
}

/** The order of a list: what is still ahead first, by its day (the undated last), then as entered */
export function planOrder(a: PlanItem, b: PlanItem) {
	return Number(a.done) - Number(b.done) || (a.day ?? 99) - (b.day ?? 99) || a.sortOrder - b.sortOrder || a.id - b.id;
}
