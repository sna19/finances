import type { Row } from '../statements.js';

/** «12.11» — a day of the statement as the lines show it */
export const day = (d: string, locale: string) => new Intl.DateTimeFormat(locale, { day: '2-digit', month: '2-digit', timeZone: 'UTC' }).format(new Date(`${d}T00:00:00Z`));

/** A foreign sum: «10.00 $» */
export const foreign = (amount: number, currency: string) => `${(amount / 100).toFixed(2)} ${({ USD: '$', EUR: '€', GBP: '£' } as Record<string, string>)[currency] ?? currency}`;

/** The lines grouped by a key, in the order they first come */
export function groupBy<K>(rows: Row[], key: (r: Row) => K): { key: K; rows: Row[]; sum: number }[] {
	const out = new Map<K, { key: K; rows: Row[]; sum: number }>();
	for (const r of rows) {
		const k = key(r);
		const g = out.get(k) ?? { key: k, rows: [], sum: 0 };
		g.rows.push(r);
		g.sum += r.amount ?? 0;
		out.set(k, g);
	}
	return [...out.values()];
}
