import type { Category, Cell } from './frame.js';

/**
 * A month lives through three phases (owner 2.12.2026: «ввод может быть трёх типов: планирование перед началом
 * месяца, в процессе месяца, по окончании — итоги»): it is planned, then its plan is approved and the month runs —
 * what happens goes into the fact, the plan is changed only on purpose and what was approved is remembered — and
 * then it is closed with its conclusions.
 */
export interface MonthState {
	approvedAt: string | null;
	closedAt: string | null;
	/** the owner's conclusions of the month */
	note: string | null;
}
export type Phase = 'plan' | 'run' | 'closed';
export const phaseOf = (s: MonthState): Phase => (s.closedAt ? 'closed' : s.approvedAt ? 'run' : 'plan');

/** A record of the month's journal: an expense written when it happened */
export interface Expense {
	id: number;
	month: string;
	/** YYYY-MM-DD */
	date: string;
	categoryId: number;
	personId: number;
	amountExpr: string | null;
	amount: number;
	note: string | null;
	cash: boolean;
	/** where the record came from: typed, a card's statement, the bank's standing order confirmed at the closing */
	source?: 'manual' | 'statement' | 'bank';
	/** a statement's record: its card's last four digits, and the name of the account they belong to */
	card?: string;
	cardName?: string | null;
	/** the parts of it paid for someone else; the rest is the payer's as its category says */
	parts?: ExpensePart[];
}

/**
 * A part of a payment made for someone else (6.12.2026): for the other person of the two — a debt between them,
 * settled with the month — or for someone outside the budget, by name, until it is paid back
 */
export interface ExpensePart {
	forPersonId: number | null;
	other: string | null;
	amount: number;
	/** paid back by the one it was for, or put in beforehand (into the common account): nothing is owed for it */
	returned: boolean;
}

/** What the month counts of a cell's plan: nothing of one switched off */
export const planOf = (c: Cell) => (c.off ? 0 : (c.plan ?? 0));
/** Planned for the month and not paid yet: neither ticked nor entered */
export const unpaidCell = (c: Cell) => !!c.plan && !c.off && !c.paid && !c.fact;

export interface ReviewRow {
	id: number;
	name: string;
	group: string;
	plan: number;
	/** the plan as approved; equal to `plan` while the month's plan is not approved */
	plan0: number;
	fact: number;
	/** of the plan, not paid yet */
	unpaid: number;
}
export interface Review {
	plan: number;
	plan0: number;
	fact: number;
	/** spent over the plan, the largest first — the unplanned included */
	over: ReviewRow[];
	/** spent, and less than planned */
	saved: ReviewRow[];
	/** planned and not paid yet */
	unpaid: ReviewRow[];
	/** the plan changed after it was approved */
	changed: ReviewRow[];
}

/**
 * The month looked back at, category by category, for the people given (both, or the one shown): where it went over
 * the plan, where less was spent, what is still not paid and where the plan was changed after its approval.
 */
export function monthReview(cats: Category[], cells: Cell[], people: number[], approved: boolean): Review {
	const by = new Map(cats.map((c) => [c.id, c]));
	const rows = new Map<number, ReviewRow>();
	for (const cell of cells) {
		const c = by.get(cell.categoryId);
		if (!c || c.isGroup || !people.includes(cell.personId)) continue;
		const r = rows.get(c.id) ?? { id: c.id, name: c.name, group: (c.parentId !== null && by.get(c.parentId)?.name) || '', plan: 0, plan0: 0, fact: 0, unpaid: 0 };
		const plan = planOf(cell);
		r.plan += plan;
		r.plan0 += approved ? (cell.plan0 ?? 0) : plan;
		r.fact += cell.fact ?? 0;
		if (unpaidCell(cell)) r.unpaid += plan;
		rows.set(c.id, r);
	}
	const all = [...rows.values()];
	const total = (k: 'plan' | 'plan0' | 'fact') => all.reduce((n, r) => n + r[k], 0);
	return {
		plan: total('plan'),
		plan0: total('plan0'),
		fact: total('fact'),
		over: all.filter((r) => r.fact > r.plan).sort((a, b) => b.fact - b.plan - (a.fact - a.plan)),
		saved: all.filter((r) => r.fact > 0 && r.fact < r.plan && !r.unpaid).sort((a, b) => b.plan - b.fact - (a.plan - a.fact)),
		unpaid: all.filter((r) => r.unpaid > 0).sort((a, b) => b.unpaid - a.unpaid),
		changed: approved ? all.filter((r) => r.plan !== r.plan0).sort((a, b) => Math.abs(b.plan - b.plan0) - Math.abs(a.plan - a.plan0)) : []
	};
}
