import type { Component } from 'svelte';
import NotebookPen from '@lucide/svelte/icons/notebook-pen';
import Scale from '@lucide/svelte/icons/scale';
import LayoutList from '@lucide/svelte/icons/layout-list';
import PiggyBank from '@lucide/svelte/icons/piggy-bank';
import FileSpreadsheet from '@lucide/svelte/icons/file-spreadsheet';
import Plane from '@lucide/svelte/icons/plane';
import ChartColumn from '@lucide/svelte/icons/chart-column';
import FlaskConical from '@lucide/svelte/icons/flask-conical';
import BookOpen from '@lucide/svelte/icons/book-open';
import Settings from '@lucide/svelte/icons/settings';
import { t } from './i18n.svelte.js';

/**
 * Every screen one goes to. The bar at the bottom shows the chosen few, in the owner's order; «Ещё» — the rest
 * (the same way as in the invest journal, the owner 6.12.2026: «кнопки снизу, графическое представление, три точки
 * и остальные кнопки в подсвечивающемся меню; возможность настроить порядок так, как я хочу»).
 */
export interface NavItem {
	href: string;
	icon: Component<{ size?: number; strokeWidth?: number }>;
	label: () => string;
}
export const NAV_ITEMS: NavItem[] = [
	{ href: '/diary', icon: NotebookPen, label: () => t('nav.diary') },
	{ href: '/', icon: Scale, label: () => t('nav.balance') },
	{ href: '/categories', icon: LayoutList, label: () => t('nav.frame') },
	{ href: '/future', icon: PiggyBank, label: () => t('nav.future') },
	{ href: '/statements', icon: FileSpreadsheet, label: () => t('stm.title') },
	{ href: '/trips', icon: Plane, label: () => t('nav.trips') },
	{ href: '/report', icon: ChartColumn, label: () => t('nav.report') },
	// 6.12.2026: the month without this or that, and with less of it — a screen of its own
	{ href: '/sim', icon: FlaskConical, label: () => t('nav.sim') },
	{ href: '/rules', icon: BookOpen, label: () => t('rules.title') },
	{ href: '/settings', icon: Settings, label: () => t('nav.settings') }
];
/** the diary first (owner 5.12.2026: «дневник на первом месте»), then the month's own screens */
export const BAR_DEFAULT = ['/diary', '/', '/categories', '/future'];
export const BAR_MAX = 4;

/** the screen a path belongs to: «/» only itself, any other — its address and everything under it */
export const navItemOf = (path: string): NavItem | undefined =>
	path === '/' ? NAV_ITEMS[1] : NAV_ITEMS.find((x) => x.href !== '/' && (path === x.href || path.startsWith(x.href + '/')));

/** the bar is kept on the device: a phone and a desk may want different ones */
export const nav = $state<{ bar: string[] }>({ bar: [...BAR_DEFAULT] });
const KEY = 'finances-nav-bar';

export function cleanBar(list: unknown): string[] {
	const known = new Set(NAV_ITEMS.map((x) => x.href));
	const out = [...new Set((Array.isArray(list) ? list : []).filter((x): x is string => typeof x === 'string' && known.has(x)))].slice(0, BAR_MAX);
	return out.length ? out : [...BAR_DEFAULT];
}
export function loadNav() {
	try {
		const raw = localStorage.getItem(KEY);
		if (raw) nav.bar = cleanBar(JSON.parse(raw));
	} catch {
		/* private mode: the usual bar */
	}
}
export function setBar(list: string[]) {
	nav.bar = cleanBar(list);
	try {
		localStorage.setItem(KEY, JSON.stringify(nav.bar));
	} catch {
		/* private mode */
	}
}
/** one place up or down; the edge stays the edge */
export function moveInBar(i: number, d: -1 | 1) {
	const list = [...nav.bar];
	if (i + d < 0 || i + d >= list.length) return;
	[list[i], list[i + d]] = [list[i + d], list[i]];
	setBar(list);
}
