/**
 * A note with a little formatting — bold, italic, underline, a highlight, a list (owner 3.12.2026: «богатый редактор,
 * с пометкой и выделениями»). It is kept as HTML of a few plain tags and nothing else: every other tag is dropped
 * with its attributes, so what one person writes can be shown to the other as it is.
 */
const OK = new Set(['b', 'strong', 'i', 'em', 'u', 's', 'mark', 'br', 'p', 'div', 'ul', 'ol', 'li']);

export function cleanRich(html: unknown): string | null {
	if (typeof html !== 'string') return null;
	let out = '';
	for (const m of html.slice(0, 20000).matchAll(/<(\/?)([a-zA-Z][a-zA-Z0-9]*)\b[^>]*>|[^<]+|</g)) {
		if (m[2]) {
			const tag = m[2].toLowerCase();
			if (OK.has(tag)) out += tag === 'br' ? '<br>' : `<${m[1]}${tag}>`;
		} else out += m[0] === '<' ? '&lt;' : m[0];
	}
	out = out.slice(0, 8000);
	return out.replace(/<[^>]*>|&nbsp;|\s/g, '') ? out : null;
}

/** The note's words alone */
export const richText = (html: string | null | undefined) => (html ?? '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
