import type { Category } from './frame.js';

/**
 * Expenses under groups (2.12.2026): a planned payment or a future expense stands under a category, and the lists
 * fold by that category's group. Each person keeps a tree of their own, so the groups of the two meet by name:
 * «Машина» of one and «Машина» of the other are one group in a shared list.
 */
export interface GroupRef {
	key: string;
	name: string;
}
export const NO_GROUP = '';

/** The group a category stands in — its parent group, or itself when it stands alone or is a group */
export function groupOf(categoryId: number | null | undefined, cats: Category[]): GroupRef | null {
	const c = cats.find((x) => x.id === categoryId);
	if (!c) return null;
	const top = c.parentId === null ? c : (cats.find((x) => x.id === c.parentId) ?? c);
	return { key: top.name.trim().toLowerCase(), name: top.name };
}

/** «Машина › Страховка» */
export function pathOf(categoryId: number | null | undefined, cats: Category[]): string {
	const c = cats.find((x) => x.id === categoryId);
	if (!c) return '';
	const parent = c.parentId === null ? null : cats.find((x) => x.id === c.parentId);
	return parent ? `${parent.name} › ${c.name}` : c.name;
}

export interface Grouped<T> {
	key: string;
	/** empty — the things without a category */
	name: string;
	items: T[];
	total: number;
}

/** The things by the group of their category, in the order the groups first appear; those without one — last */
export function byGroup<T extends { categoryId?: number | null; amount: number | null }>(things: T[], cats: Category[]): Grouped<T>[] {
	const out = new Map<string, Grouped<T>>();
	for (const x of things) {
		const g = groupOf(x.categoryId, cats);
		const key = g?.key ?? NO_GROUP;
		const cur = out.get(key) ?? { key, name: g?.name ?? '', items: [], total: 0 };
		cur.items.push(x);
		cur.total += x.amount ?? 0;
		out.set(key, cur);
	}
	return [...out.values()].sort((a, b) => Number(a.key === NO_GROUP) - Number(b.key === NO_GROUP));
}

/** Which folds are closed, kept on the device under a name of the screen */
export function foldStore(name: string) {
	const read = (): string[] => {
		try {
			const v = JSON.parse(localStorage.getItem(`finances-folds-${name}`) ?? '[]');
			return Array.isArray(v) ? v : [];
		} catch {
			return [];
		}
	};
	const write = (keys: string[]) => {
		try {
			localStorage.setItem(`finances-folds-${name}`, JSON.stringify(keys));
		} catch {
			/* a private window: until the page is closed */
		}
	};
	return { read, write };
}
