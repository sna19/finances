/**
 * Proposals for the next month (6.12.2026, the spec «Финансы — конец месяца», stage 3): at the month's conclusions the
 * app gathers what the month has shown — planned and not paid, a new monthly payment, one that stopped, one whose sum
 * changed, a deal in parts that ended, a category off its plan three months running, an open task — and the owner
 * answers each «принять» or «нет». What is taken goes into the next month's plan or diary at once.
 */
export const PROPOSAL_KINDS = ['unpaid', 'fresh', 'stopped', 'changed', 'ends', 'trend', 'task', 'own'] as const;
export type ProposalKind = (typeof PROPOSAL_KINDS)[number];
export type ProposalStatus = 'wait' | 'yes' | 'no';

/** what «принять» changed: the next month's plan of the cell (typed, before and after), or a task's subject */
export interface ProposalResult {
	month: string;
	before: string | null;
	after: string | null;
}

export interface Proposal {
	kind: ProposalKind;
	/** which one of its kind: a cell, a merchant, a task */
	key: string;
	status: ProposalStatus;
	/** the next month's plan it changes: its category and person (tasks have none) */
	categoryId: number | null;
	personId: number | null;
	/** what it is about: a merchant, a balance's line, a task's words */
	label: string;
	/**
	 * the sum: what comes into the plan (unpaid, fresh), what leaves it (stopped, ends), the new monthly sum (changed),
	 * the average spent (trend); 0 for tasks
	 */
	amount: number;
	/** changed: the sum before; trend: the plan it is measured against */
	from?: number;
	/** trend: spent over the plan, or under it */
	dir?: 'up' | 'down';
	/** a task of the diary */
	entryId?: number;
	result?: ProposalResult | null;
}

/** what «принять» does to the next month's plan: the sum added (negative — taken away), or the plan set */
export function planChange(p: Proposal): { add: number } | { set: number } | null {
	switch (p.kind) {
		case 'unpaid':
		case 'fresh':
			return { add: p.amount };
		case 'stopped':
		case 'ends':
			return { add: -p.amount };
		case 'changed':
			return { add: p.amount - (p.from ?? p.amount) };
		case 'trend':
			return { set: p.amount };
		default:
			return null;
	}
}

/** What the next month remembers of the month before it, beside its conclusions: shown when it is planned */
export interface Changes {
	/** the month looked back at */
	month: string;
	/** the proposals taken, with what became of them: the plan still as taken, changed since; a task done or not */
	taken: (Proposal & { fate: 'kept' | 'changed' | 'done' | 'open' })[];
	/** the categories that went over the plan, and those that spent less — the largest first */
	over: { id: number; name: string; plan: number; fact: number }[];
	saved: { id: number; name: string; plan: number; fact: number }[];
	/** monthly payments that appeared, and those that stopped */
	fresh: Proposal[];
	stopped: Proposal[];
}
