import { addMonths } from './money.js';

/**
 * Stage 4 — future expenses, apart from the database: when each is due next, how many contributions are left
 * until then and how much a month it takes; the year ahead month by month.
 */
export interface Goal {
	id: number;
	personId: number;
	name: string;
	/**
	 * yearly — every year in its month; once — by a month; someday — wanted, no date yet (owner 5.12.2026: «хочу, но
	 * не знаю когда»): it stands in a list ordered by importance (`sortOrder`) and asks for nothing a month until it
	 * is given a month
	 */
	kind: 'yearly' | 'once' | 'someday';
	/** yearly: «02»; once: «2027-06»; someday: «» */
	due: string;
	amountExpr: string | null;
	amount: number;
	savedExpr: string | null;
	saved: number;
	savedMonth: string | null;
	paidThrough: string | null;
	note: string | null;
	sortOrder: number;
	done: boolean;
	/** the category it belongs to: the list is grouped by its group */
	categoryId?: number | null;
	tags?: number[];
}

export const monthsBetween = (from: string, to: string) => (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5)) - Number(from.slice(5));

/** The month the goal is due next, seen from `now`: a yearly one — its first occurrence not paid yet */
/** with a month of its own — it takes part in the months ahead and in what is set aside monthly */
export const dated = (g: Pick<Goal, 'kind'>) => g.kind !== 'someday';

export function nextDue(g: Goal, now: string): string {
	if (g.kind === 'someday') return '';
	if (g.kind === 'once') return g.due;
	let m = `${now.slice(0, 4)}-${g.due}`;
	// this year's occurrence already behind and paid (or never tracked) — the next year's
	if (m < now) m = addMonths(m, 12);
	while (g.paidThrough && m <= g.paidThrough) m = addMonths(m, 12);
	return m;
}

export interface GoalPlan {
	goal: Goal;
	due: string;
	/** whole months from now to the due month; 0 — due this month, negative — overdue */
	monthsLeft: number;
	/** still to set aside */
	need: number;
	/** this month's contribution; 0 when this month's is already set aside or nothing is needed */
	now: number;
	/** the contribution of each month that follows, until the due month */
	monthly: number;
	/** this month's contribution is already set aside */
	savedThisMonth: boolean;
}

/**
 * Equal contributions in every month from now to the month before the due one. Due this month (or overdue) — the
 * whole rest is needed now.
 */
export function planOf(g: Goal, now: string): GoalPlan {
	// no date — no contributions asked for: only what is still missing is known
	if (g.kind === 'someday') return { goal: g, due: '', monthsLeft: 9999, need: Math.max(0, g.amount - g.saved), now: 0, monthly: 0, savedThisMonth: false };
	const due = nextDue(g, now);
	const monthsLeft = monthsBetween(now, due);
	const need = Math.max(0, g.amount - g.saved);
	const savedThisMonth = g.savedMonth !== null && g.savedMonth >= now;
	const left = monthsLeft - (savedThisMonth ? 1 : 0);
	const each = left > 0 ? Math.ceil(need / left / 100) * 100 : need;
	return { goal: g, due, monthsLeft, need, now: savedThisMonth && monthsLeft > 0 ? 0 : Math.min(each, need), monthly: left > 0 ? Math.min(each, need) : 0, savedThisMonth };
}

export interface AheadMonth {
	month: string;
	items: GoalPlan[];
	total: number;
}

/** The months ahead, `count` of them from `now`, each with what falls due in it (a yearly goal — once) */
export function ahead(goals: Goal[], now: string, count = 12): AheadMonth[] {
	const plans = goals.filter((g) => !g.done && dated(g)).map((g) => planOf(g, now));
	return Array.from({ length: count }, (_, i) => {
		const month = addMonths(now, i);
		// what is overdue stands in the current month: it is needed now
		const items = plans.filter((p) => p.due === month || (i === 0 && p.due < now)).sort((a, b) => a.goal.sortOrder - b.goal.sortOrder || a.goal.id - b.goal.id);
		return { month, items, total: items.reduce((s, p) => s + p.goal.amount, 0) };
	});
}

export interface GoalsTotal {
	/** to set aside this month */
	now: number;
	/** set aside so far, for all open goals */
	saved: number;
	/** falls due within the year ahead */
	year: number;
	/** the same as an even monthly sum */
	average: number;
	/** every open goal's contribution of this month is already set aside */
	savedThisMonth: boolean;
	count: number;
}

export function goalsTotal(goals: Goal[], now: string): GoalsTotal {
	const open = goals.filter((g) => !g.done && dated(g)).map((g) => planOf(g, now));
	const year = ahead(goals, now, 12).reduce((s, m) => s + m.total, 0);
	return {
		now: open.reduce((s, p) => s + p.now, 0),
		saved: open.reduce((s, p) => s + p.goal.saved, 0),
		year,
		average: Math.round(year / 12 / 100) * 100,
		savedThisMonth: open.length > 0 && open.every((p) => p.savedThisMonth || p.need === 0),
		count: open.length
	};
}

/** After the month's contribution is set aside: each open goal's `saved` grows by its «now» */
export function contribute(goals: Goal[], now: string): { id: number; saved: number }[] {
	return goals
		.filter((g) => !g.done && dated(g))
		.map((g) => planOf(g, now))
		.filter((p) => !p.savedThisMonth)
		.map((p) => ({ id: p.goal.id, saved: p.goal.saved + p.now }));
}
