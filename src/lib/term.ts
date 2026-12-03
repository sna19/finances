import { addMonths, periodOf, type Period } from './money.js';

/**
 * A category's term (owner 3.12.2026: «скидки заканчиваются, я выпадаю и плачу полную цену, обнаруживаю это только
 * потом… категорию можно сделать напоминанием — она высветится красным, будет показана в месяце вначале»). Far —
 * nothing to do yet; near — the day falls in the month shown or in the one after it (a month's warning); over — the
 * day has passed and the term still stands unanswered.
 */
export type TermState = 'none' | 'far' | 'near' | 'over';
export function termState(date: string | null | undefined, month: string, period: Period, today: string): TermState {
	if (!date) return 'none';
	if (date < today) return 'over';
	return date <= periodOf(addMonths(month, 1), period).to ? 'near' : 'far';
}

/** The new price takes the place of the old in a month the term's day falls in, and in every month after it */
export const termApplies = (date: string | null | undefined, month: string, period: Period) => !!date && date <= periodOf(month, period).to;

/** A sum divided as the parts were: what the two planned of the old price, each keeps the same share of the new */
export function spread(total: number, parts: number[]): number[] {
	const all = parts.reduce((n, x) => n + x, 0);
	if (!all) return parts.map((_, i) => (i ? 0 : total));
	const out = parts.map((x) => Math.floor((total * x) / all));
	out[0] += total - out.reduce((n, x) => n + x, 0);
	return out;
}
