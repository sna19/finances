import { budgetMonth, CALENDAR, isPeriod, thisMonth, type Period } from './money.js';

/** What the screens share while the app is open: the month looked at, whose records, the theme. */
class Ui {
	month = $state(thisMonth());
	/** a person's id, or 'all' — both with the family's total */
	view = $state<number | 'all'>('all');
	dark = $state(false);
	/** when the family's month starts: read from the server before the screens ask for «this month» */
	period = $state<Period>(CALENDAR);
	ready = $state(false);
	/** the family's month that today belongs to */
	get now() {
		return budgetMonth(new Date(), this.period);
	}
	setPeriod(p: Period) {
		const was = this.now;
		this.period = p;
		// the month looked at follows «today» while it was today's
		if (this.month === was) this.month = this.now;
		try {
			localStorage.setItem('finances-period', JSON.stringify(p));
		} catch {
			/* ignore */
		}
	}
	async init() {
		try {
			const r = await fetch('/api/setup').then((x) => (x.ok ? x.json() : null));
			if (isPeriod(r?.period)) this.setPeriod(r.period);
		} catch {
			/* offline: what the device remembers stays */
		}
		this.ready = true;
	}
	constructor() {
		if (typeof window === 'undefined') return;
		try {
			const p = JSON.parse(localStorage.getItem('finances-period') ?? 'null');
			if (isPeriod(p)) {
				this.period = p;
				this.month = budgetMonth(new Date(), p);
			}
		} catch {
			/* ignore */
		}
		try {
			const v = JSON.parse(localStorage.getItem('finances-view') ?? '"all"');
			if (v === 'all' || Number.isInteger(v)) this.view = v;
		} catch {
			/* ignore */
		}
		const mq = window.matchMedia('(prefers-color-scheme: dark)');
		this.dark = mq.matches;
		mq.addEventListener('change', (e) => (this.dark = e.matches));
	}
	setView(v: number | 'all') {
		this.view = v;
		try {
			localStorage.setItem('finances-view', JSON.stringify(v));
		} catch {
			/* ignore */
		}
	}
}
export const ui = new Ui();

export async function api(url: string, body?: unknown, offline = 'Нет связи с сервером') {
	const r = await fetch(url, body === undefined ? undefined : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
	if (!r) throw new Error(offline);
	const j = await r.json().catch(() => ({}));
	if (!r.ok) throw new Error(j.message ?? offline);
	return j;
}
