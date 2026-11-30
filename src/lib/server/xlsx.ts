import { unzipSync, strFromU8 } from 'fflate';

/**
 * A small reader of .xlsx (stage 3: the owner's spreadsheet is carried over once): the sheets with every cell's
 * value and formula. Only what the import needs — no styles, no dates, no merged cells.
 */
export interface XCell {
	v: string | number | null;
	/** the formula without «=», when the cell has one */
	f: string | null;
}
export interface XSheet {
	name: string;
	hidden: boolean;
	cells: Map<string, XCell>;
}

const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unesc = (s: string) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => (e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : (ENT[e] ?? m)));
const attr = (tag: string, name: string) => new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(tag)?.[1];
const texts = (xml: string) => [...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => unesc(m[1])).join('');

export function readXlsx(data: Uint8Array): XSheet[] {
	const zip = unzipSync(data, { filter: (f) => /^xl\/(workbook\.xml|sharedStrings\.xml|_rels\/workbook\.xml\.rels|worksheets\/[^/]+\.xml)$/.test(f.name) });
	const file = (name: string) => (zip[name] ? strFromU8(zip[name]) : '');
	const shared = [...file('xl/sharedStrings.xml').matchAll(/<si>([\s\S]*?)<\/si>|<si\/>/g)].map((m) => texts(m[1] ?? ''));
	const rels = new Map([...file('xl/_rels/workbook.xml.rels').matchAll(/<Relationship\s[^>]*>/g)].map((m) => [attr(m[0], 'Id')!, attr(m[0], 'Target')!]));
	const out: XSheet[] = [];
	for (const m of file('xl/workbook.xml').matchAll(/<sheet\s[^>]*>/g)) {
		const target = rels.get(attr(m[0], 'r:id') ?? '') ?? '';
		const xml = file(target.startsWith('/') ? target.slice(1) : `xl/${target}`);
		const cells = new Map<string, XCell>();
		for (const c of xml.matchAll(/<c\s([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
			const ref = attr(c[1], 'r');
			const body = c[2] ?? '';
			if (!ref) continue;
			const t = attr(c[1], 't');
			const raw = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
			const fm = /<f(?:\s[^>]*)?>([\s\S]*?)<\/f>/.exec(body)?.[1];
			let v: string | number | null = null;
			if (t === 's' && raw !== undefined) v = shared[Number(raw)] ?? '';
			else if (t === 'inlineStr') v = texts(body);
			else if (raw !== undefined) v = t === 'str' || t === 'b' || t === 'e' ? unesc(raw) : Number.isFinite(Number(raw)) ? Number(raw) : unesc(raw);
			if (v !== null || fm !== undefined) cells.set(ref, { v, f: fm !== undefined ? unesc(fm) : null });
		}
		out.push({ name: unesc(attr(m[0], 'name') ?? ''), hidden: (attr(m[0], 'state') ?? 'visible') !== 'visible', cells });
	}
	return out;
}

export const colNum = (letters: string) => [...letters].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);
export function colName(n: number): string {
	let s = '';
	for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
	return s;
}
