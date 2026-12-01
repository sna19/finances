/**
 * Tags (2.12.2026), apart from the database: a tag is typed where the expense is named — «Страховка #киа» — and
 * leaves the name clean. Letters, digits, «_» and «-» in any language; the case does not matter.
 */
export interface Tag {
	id: number;
	name: string;
}
const TAG = /(^|\s)#([\p{L}\p{N}_-]{1,30})/gu;

/** «Страховка #киа #2027» → the name «Страховка» and the tags «киа», «2027» */
export function parseTags(text: string): { name: string; tags: string[] } {
	const tags: string[] = [];
	const name = text
		.replace(TAG, (_, sp: string, tag: string) => {
			if (!tags.some((x) => x.toLowerCase() === tag.toLowerCase())) tags.push(tag);
			return sp;
		})
		.replace(/\s+/g, ' ')
		.trim();
	return { name, tags };
}

/** A tag typed alone, with or without its «#»: cleaned, or null when it is not a tag */
export function cleanTag(v: unknown): string | null {
	const s = typeof v === 'string' ? v.trim().replace(/^#/, '') : '';
	return /^[\p{L}\p{N}_-]{1,30}$/u.test(s) ? s : null;
}

/** What stands under each tag: the sum of the amounts of the things that carry it */
export function tagSums(things: { amount: number | null; tags?: number[] }[]): Map<number, number> {
	const out = new Map<number, number>();
	for (const x of things) for (const id of x.tags ?? []) out.set(id, (out.get(id) ?? 0) + (x.amount ?? 0));
	return out;
}
