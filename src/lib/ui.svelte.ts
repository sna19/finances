import { thisMonth } from './money.js';

/** What the screens share while the app is open: the month looked at, whose records, the theme. */
class Ui {
	month = $state(thisMonth());
	/** a person's id, or 'all' — both with the family's total */
	view = $state<number | 'all'>('all');
	dark = $state(false);
	constructor() {
		if (typeof window === 'undefined') return;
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
