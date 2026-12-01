import type { Category, Cell } from './frame.js';

/**
 * Stage 5 — the shared household, apart from the database. Each of the two pays from their own cards; some
 * categories are the family's. The month is settled: who paid how much of the family's expenses against their
 * share of them, and so who owes whom.
 */
export type Split = { mode: 'half' } | { mode: 'income' } | { mode: 'custom'; pct: number };
export const DEFAULT_SPLIT: Split = { mode: 'half' };

export function isSplit(v: unknown): v is Split {
	const o = v as Split | null;
	if (!o || typeof o !== 'object') return false;
	if (o.mode === 'half' || o.mode === 'income') return true;
	return o.mode === 'custom' && Number.isFinite(o.pct) && o.pct >= 0 && o.pct <= 100;
}

/** A category is the family's when it is marked so, or its group is */
export function isShared(c: Category, cats: Category[]): boolean {
	return c.shared || (c.parentId !== null && !!cats.find((g) => g.id === c.parentId)?.shared);
}

/** What a person paid for the family in a month: the fact of their shared categories */
export function sharedPaid(personId: number, cats: Category[], cells: Cell[]): number {
	const ids = new Set(cats.filter((c) => !c.isGroup && isShared(c, cats)).map((c) => c.id));
	return cells.reduce((s, c) => s + (c.personId === personId && ids.has(c.categoryId) ? (c.fact ?? 0) : 0), 0);
}

export interface Side {
	personId: number;
	/** paid for the family this month */
	paid: number;
	/** own income of the month, without what the other passed */
	income: number;
	/** already passed to the other this month (the balance's transfers) */
	passed: number;
}
export interface Settlement {
	total: number;
	/** the first person's part of the shared expenses, %; the second's is the rest */
	pct: number;
	shares: [number, number];
	/** who has paid less than their share and owes the difference; null — even */
	debtor: number | null;
	creditor: number | null;
	owes: number;
	/** of that, already passed this month (debtor to creditor, less what went back) */
	passed: number;
	/** still to pass; negative — more was passed than is owed */
	rest: number;
}

export function settle(a: Side, b: Side, split: Split): Settlement {
	const total = a.paid + b.paid;
	const both = a.income + b.income;
	const pct = split.mode === 'half' ? 50 : split.mode === 'custom' ? split.pct : both > 0 ? Math.round((a.income / both) * 1000) / 10 : 50;
	const shareA = Math.round((total * pct) / 100);
	const shares: [number, number] = [shareA, total - shareA];
	const diff = shareA - a.paid; // positive: the first paid less than their share
	if (diff === 0) return { total, pct, shares, debtor: null, creditor: null, owes: 0, passed: 0, rest: 0 };
	const [debtor, creditor] = diff > 0 ? [a, b] : [b, a];
	const owes = Math.abs(diff);
	const passed = debtor.passed - creditor.passed;
	return { total, pct, shares, debtor: debtor.personId, creditor: creditor.personId, owes, passed, rest: owes - passed };
}
