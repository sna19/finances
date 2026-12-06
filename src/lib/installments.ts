/**
 * Deals paid in parts (6.12.2026, the owner: «каким образом расход, оплаченный тремя частями, появится — чтобы я знал
 * будущие расходы и сколько осталось… и покажется списком всех текущих оплат в рассрочку»). A deal is known by its
 * expected payments: from a statement (its card, merchant key, total and number of payments) or written by hand
 * (key «manual:<record>»). The same on the server and on the screen.
 */

/** a purchase in `n` equal payments; the first takes the agorot left over, as the cards do */
export function splitPayments(total: number, n: number): number[] {
	if (!Number.isInteger(n) || n < 1 || total <= 0) return [];
	const base = Math.floor(total / n);
	return [total - base * (n - 1), ...Array(n - 1).fill(base)];
}

export interface DealPayment {
	id: number;
	month: string;
	n: number;
	amount: number;
	status: 'open' | 'paid';
}
export interface Deal {
	key: string;
	merchant: string;
	card: string | null;
	categoryId: number;
	personId: number;
	/** payments in all */
	of: number;
	/** the deal's whole sum, when known */
	total: number | null;
	/** written by hand, not yet seen in a statement */
	manual: boolean;
	payments: DealPayment[];
	/** paid so far (the payments before the first one known count as paid) */
	paid: number;
	/** still to pay */
	left: number;
	/** the next payment waited for, and the deal's last month */
	next: DealPayment | null;
	last: string;
}

export interface ExpectedRow {
	id: number;
	month: string;
	categoryId: number;
	personId: number;
	card: string | null;
	key: string;
	merchant: string;
	amount: number;
	n: number;
	of: number;
	total: number | null;
	status: 'open' | 'paid';
}

/** the expected payments as deals: those still paid first, the nearest end first; what ended — after, latest first */
export function dealsOf(rows: ExpectedRow[]): Deal[] {
	const by = new Map<string, ExpectedRow[]>();
	for (const r of rows) {
		const k = `${r.card ?? ''}|${r.key}|${r.total ?? ''}|${r.of}`;
		by.set(k, [...(by.get(k) ?? []), r]);
	}
	const deals = [...by.entries()].map(([key, rs]): Deal => {
		const ps = rs.sort((a, b) => a.n - b.n).map((r) => ({ id: r.id, month: r.month, n: r.n, amount: r.amount, status: r.status }));
		const open = ps.filter((p) => p.status === 'open');
		const head = rs[rs.length - 1];
		return {
			key,
			merchant: head.merchant,
			card: head.card,
			categoryId: head.categoryId,
			personId: head.personId,
			of: head.of,
			total: head.total,
			manual: head.key.startsWith('manual:'),
			payments: ps,
			paid: head.of - open.length,
			left: open.reduce((n, p) => n + p.amount, 0),
			next: open[0] ?? null,
			last: ps[ps.length - 1].month
		};
	});
	return deals.sort((a, b) => Number(!a.next) - Number(!b.next) || (a.next ? a.last.localeCompare(b.last) || b.left - a.left : b.last.localeCompare(a.last)));
}
