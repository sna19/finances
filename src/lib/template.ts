import { dueIn, type Category, type Cell } from './frame.js';

/**
 * A named benchmark (owner 3.12.2026: «именной бенчмарк — категории месяца планирования, сохранённые как бенчмарк;
 * можно несколько; управлять ими так же, как месячным планированием, единым кодом экрана»). It is kept as a month
 * of its own with a key no real month has — a year below 1000 («0001-03») — so the whole screen of categories
 * works on it as on any month, and «план из…» takes from it as from one.
 */
export interface Template {
	key: string;
	name: string;
}
export const isTemplate = (month: string) => month < '1000';
export const templateKey = (id: number) => `${String(Math.floor((id - 1) / 12) + 1).padStart(4, '0')}-${String(((id - 1) % 12) + 1).padStart(2, '0')}`;

/**
 * What an ordinary month costs by a benchmark in a given month, for the people given: every category paid monthly,
 * and one paid once in several months — only when it falls in that month. What is switched off does not count.
 */
export function templateLoad(cats: Category[], cells: Cell[], month: string, people: number[]): number {
	const by = new Map(cats.map((c) => [c.id, c]));
	return cells.reduce((n, cell) => {
		const c = by.get(cell.categoryId);
		if (!c || c.archived || cell.off || !people.includes(cell.personId) || !(c.every <= 1 || dueIn(c, month))) return n;
		return n + (cell.plan ?? 0);
	}, 0);
}

/**
 * How heavy a month is, from 0 (light) to 1 (heavy). Against a benchmark — by what the future expenses add to an
 * ordinary month: a tenth of it is still light, a third and more is heavy. Without one — against the year's
 * heaviest month.
 */
export const loadLevel = (extra: number, base: number, max: number) => Math.max(0, Math.min(1, base > 0 ? extra / base / 0.4 : max > 0 ? extra / max : 0));
/** The level as a colour: green through yellow to red, of one lightness, so the bar's height says the same thing */
export const loadColor = (level: number, dark = false) => `oklch(${dark ? 0.72 : 0.68} 0.17 ${Math.round(150 - 122 * level)})`;
