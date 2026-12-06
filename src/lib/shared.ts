import type { Category, Cell } from './frame.js';
import type { Expense } from './month.js';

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
	return purposeOf(c, cats) === 'family';
}

/**
 * Whom a category is for (owner 3.12.2026: «отделить личные расходы и расходы на семью… сколько всего я плачу за
 * семью, сколько она, сколько вся сумма»): the family, one of the people, or — nothing said — whoever pays it. Its
 * own answer first, then its group's: a category of the family's group may be one person's own, or — `forPersonId`
 * 0 — said to be whoever's pays it. «Кто платит» is another matter: that is the column the number stands in.
 */
export type Purpose = 'family' | number | null;
export function purposeOf(c: Category, cats: Category[]): Purpose {
	if (c.shared) return 'family';
	if (c.forPersonId != null) return c.forPersonId || null;
	const g = c.parentId !== null ? cats.find((x) => x.id === c.parentId) : undefined;
	if (g?.shared) return 'family';
	return g?.forPersonId || null;
}

export interface PurposeSums {
	/** paid for the family, for oneself, for the other person */
	family: number;
	own: number;
	other: number;
	total: number;
}
/** What a person pays in a month by whom it is for — of the plan (what is switched off not counted) or of the fact */
export function purposeSums(personId: number, cats: Category[], cells: Cell[], what: 'plan' | 'fact'): PurposeSums {
	const out: PurposeSums = { family: 0, own: 0, other: 0, total: 0 };
	const by = new Map(cats.map((c) => [c.id, c]));
	for (const cell of cells) {
		const c = by.get(cell.categoryId);
		if (!c || cell.personId !== personId) continue;
		const v = what === 'plan' ? (cell.off ? 0 : (cell.plan ?? 0)) : (cell.fact ?? 0);
		const p = purposeOf(c, cats);
		out[p === 'family' ? 'family' : p === null || p === personId ? 'own' : 'other'] += v;
		out.total += v;
	}
	return out;
}

/** What is paid for the family, group by group: each person's part and the sum; the categories outside groups — last */
export function familyByGroup(people: number[], cats: Category[], cells: Cell[], what: 'plan' | 'fact') {
	const by = new Map(cats.map((c) => [c.id, c]));
	const rows = new Map<number, { id: number; name: string; sums: number[]; total: number }>();
	for (const cell of cells) {
		const c = by.get(cell.categoryId);
		const i = people.indexOf(cell.personId);
		if (!c || i < 0 || purposeOf(c, cats) !== 'family') continue;
		const v = what === 'plan' ? (cell.off ? 0 : (cell.plan ?? 0)) : (cell.fact ?? 0);
		if (!v) continue;
		const g = c.parentId !== null ? by.get(c.parentId) : undefined;
		const row = rows.get(g?.id ?? 0) ?? { id: g?.id ?? 0, name: g?.name ?? '', sums: people.map(() => 0), total: 0 };
		row.sums[i] += v;
		row.total += v;
		rows.set(row.id, row);
	}
	return [...rows.values()].sort((a, b) => Number(!a.id) - Number(!b.id) || b.total - a.total);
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
	/** paid for the other: a part of a payment that was the other's (the other owes it whole, not by shares) */
	lent?: number;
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
	// positive: the first paid less than their share; what one paid for the other is owed whole
	const diff = shareA - a.paid - (a.lent ?? 0) + (b.lent ?? 0);
	if (diff === 0) return { total, pct, shares, debtor: null, creditor: null, owes: 0, passed: 0, rest: 0 };
	const [debtor, creditor] = diff > 0 ? [a, b] : [b, a];
	const owes = Math.abs(diff);
	const passed = debtor.passed - creditor.passed;
	return { total, pct, shares, debtor: debtor.personId, creditor: creditor.personId, owes, passed, rest: owes - passed };
}

/**
 * The month's cells by whom the money was for, not by who paid (6.12.2026, the owner: «переключать раз с
 * разделением, а другой раз без»): a part paid by one for the other moves into the other's cell of the same
 * category; a part for someone outside the budget leaves the month's spending and is listed apart. `lent` — what
 * each person paid for the other and is still owed. Without parts the cells are the same.
 */
export interface Outside {
	categoryId: number;
	payerId: number;
	other: string;
	amount: number;
	returned: boolean;
}
export function assignParts(cells: Cell[], expenses: Expense[], mode: 'whom' | 'paid' = 'whom') {
	const out = new Map(cells.map((c) => [`${c.categoryId}|${c.personId}`, { ...c }]));
	const outside: Outside[] = [];
	const lent = new Map<number, number>();
	const cell = (categoryId: number, personId: number) => {
		const k = `${categoryId}|${personId}`;
		if (!out.has(k)) out.set(k, { categoryId, personId, planExpr: null, plan: null, factExpr: null, fact: null });
		return out.get(k)!;
	};
	for (const e of expenses)
		for (const p of e.parts ?? []) {
			// a part the other has already put in (into the common account, say) is owed no more
			if (p.forPersonId !== null) {
				if (!p.returned) lent.set(e.personId, (lent.get(e.personId) ?? 0) + p.amount);
			} else outside.push({ categoryId: e.categoryId, payerId: e.personId, other: p.other ?? '', amount: p.amount, returned: p.returned });
			if (mode === 'paid') continue;
			const from = cell(e.categoryId, e.personId);
			from.fact = (from.fact ?? 0) - p.amount;
			if (p.forPersonId !== null) {
				const to = cell(e.categoryId, p.forPersonId);
				to.fact = (to.fact ?? 0) + p.amount;
			}
		}
	return { cells: [...out.values()], outside, lent };
}

/** the cells with the parts for someone else taken out: what each paid for themselves and the family */
export function withoutParts(cells: Cell[], expenses: Expense[]): Cell[] {
	const out = new Map(cells.map((c) => [`${c.categoryId}|${c.personId}`, { ...c }]));
	for (const e of expenses)
		for (const p of e.parts ?? []) {
			const c = out.get(`${e.categoryId}|${e.personId}`);
			if (c) c.fact = (c.fact ?? 0) - p.amount;
		}
	return [...out.values()];
}
