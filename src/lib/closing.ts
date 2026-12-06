/**
 * The month's closing step by step (6.12.2026, the spec «Закрытие месяца и выводы»): seven steps on the month's card,
 * each to be passed on any day; the app remembers where it stopped. Shared by the server and the screen.
 */
export const CLOSE_STEPS = ['statements', 'bank', 'missing', 'check', 'shared', 'conclusions', 'close'] as const;
export type CloseStep = (typeof CLOSE_STEPS)[number];

/** what the owner answered on the way: kept with the month, read again by the proposals for the next one */
export interface CloseData {
	/** standing orders of the balance that did not go this month (line ids) */
	skipped?: number[];
	/** a monthly payment that did not come: wait for it, or it has stopped (by `Recurring.id`) */
	missing?: Record<string, 'wait' | 'stopped'>;
	/** a new monthly payment: it is one, or it is not (by `Recurring.id`) */
	fresh?: Record<string, 'yes' | 'no'>;
}

/** A card of the month: is its statement in, and does its sum meet the balance's line */
export interface CardState {
	accountId: number;
	personId: number;
	name: string;
	last4: string | null;
	/** what the balance says the card charges this month; null — not typed */
	line: number | null;
	/** the statement's lines of this card in the month's import, and their sum */
	n: number;
	sum: number;
	/** the issuer's own total, when the statement gives one */
	total: number | null;
}

/** A standing order of the balance (section «Постоянные»), as the closing confirms it */
export interface BankLine {
	id: number;
	personId: number;
	label: string;
	/** the balance's sum of this month: last month's, handed on */
	amount: number | null;
	categoryId: number | null;
	noLink: boolean;
	/** the record that confirmed it */
	expense: { id: number; amount: number } | null;
	skipped: boolean;
}

/** A card's payment that comes every month, seen in the statements written */
export interface Recurring {
	/** card and merchant's key */
	id: string;
	merchant: string;
	card: string | null;
	categoryId: number;
	personId: number;
	/** its latest sum, and the latest month it came in */
	amount: number;
	last: string;
}

/** A payment of a deal in parts expected this month and not come */
export interface Expected {
	id: number;
	merchant: string;
	amount: number;
	n: number;
	of: number;
	categoryId: number;
	personId: number;
	card: string | null;
}

export interface Closing {
	month: string;
	/** 1..7 — the step the closing stands at; 0 — not begun */
	step: number;
	data: CloseData;
	/** the month's import: none, waiting to be written, written */
	statements: 'none' | 'open' | 'written';
	/** lines of the import still waiting for an answer */
	waiting: number;
	cards: CardState[];
	bank: BankLine[];
	expected: Expected[];
	/** monthly payments that have not come for the second month */
	missing: Recurring[];
	/** payments that came two months running for the first time, and new standing orders */
	fresh: Recurring[];
}

/** what is still to be done in a step: nothing — it is passed */
export function stepLeft(c: Closing, s: CloseStep): number {
	switch (s) {
		case 'statements':
			return c.statements === 'written' ? c.waiting + c.cards.filter((x) => x.line && !x.n).length : 1;
		case 'bank':
			return c.bank.filter((b) => !b.noLink && !b.skipped && (!b.categoryId || !b.expense) && b.amount !== 0).length;
		case 'missing':
			return c.expected.length + c.missing.filter((r) => !c.data.missing?.[r.id]).length + c.fresh.filter((r) => !c.data.fresh?.[r.id]).length + c.bank.filter((b) => b.skipped && !c.data.missing?.[`line:${b.id}`]).length;
		default:
			return 0;
	}
}
