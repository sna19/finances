import { t } from './i18n.svelte.js';

/**
 * Every section of every screen folds to its heading and opens again (owner 3.12.2026: «для всех разделов —
 * свернуть / развернуть каждый раздел; помни состояние каждого раздела для каждой страницы»). An action on the
 * section: it puts a disclosure arrow at the start of the heading — an `h2`, or a `header` — and keeps on this
 * device which sections are folded, by a key of the page and the section.
 */
const KEY = 'finances-sections';
const read = (): Record<string, 1> => {
	try {
		return JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {};
	} catch {
		return {};
	}
};
const ARROW = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';

export function foldable(node: HTMLElement, key: string) {
	const head = node.querySelector<HTMLElement>(':scope > h2, :scope > header');
	if (!head) return;
	const into = head.matches('h2') ? head : (head.querySelector<HTMLElement>('h2') ?? head);
	const btn = document.createElement('button');
	btn.type = 'button';
	btn.className = 'foldbtn';
	btn.innerHTML = ARROW;
	const set = (folded: boolean) => {
		node.toggleAttribute('data-folded', folded);
		btn.setAttribute('aria-expanded', String(!folded));
		btn.setAttribute('aria-label', t(folded ? 'fold.one.open' : 'fold.one.close'));
	};
	set(!!read()[key]);
	btn.addEventListener('click', (e) => {
		e.stopPropagation();
		const all = read();
		const folded = !node.hasAttribute('data-folded');
		if (folded) all[key] = 1;
		else delete all[key];
		try {
			localStorage.setItem(KEY, JSON.stringify(all));
		} catch {
			/* a private window: folded until the page is left */
		}
		set(folded);
	});
	into.prepend(btn);
	return { destroy: () => btn.remove() };
}
