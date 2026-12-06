import { unzipSync, strFromU8 } from 'fflate';

/**
 * A small reader of .xlsx (stage 3: the owner's spreadsheet is carried over once; 6.12.2026: the cards' statements
 * every month): the sheets with every cell's value and formula. Only what the imports need — no styles, no merged
 * cells; a date is the number Excel keeps (see `excelDate`). Some writers prefix every element with a namespace
 * («<x:sheet>») and point at the parts with absolute paths («/xl/worksheets/sheet1.xml»): both are read.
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
	/** a part's text with the elements' namespace prefixes dropped: «<x:c r="A1">» reads as «<c r="A1">» */
	const file = (name: string) => (zip[name] ? strFromU8(zip[name]).replace(/<(\/?)[A-Za-z][\w.-]*:(?=[A-Za-z])/g, '<$1') : '');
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

/** A sheet as rows of values: `rows[r][c]`, both from 0 (row 1, column A is `rows[0][0]`); empty cells are null */
export type Value = string | number | null;
export interface Table {
	name: string;
	rows: Value[][];
}
export function tableOf(s: XSheet): Table {
	const rows: Value[][] = [];
	for (const [ref, c] of s.cells) {
		const m = /^([A-Z]+)(\d+)$/.exec(ref);
		if (!m || c.v === null || c.v === '') continue;
		const r = Number(m[2]) - 1;
		const col = colNum(m[1]) - 1;
		while (rows.length <= r) rows.push([]);
		const row = rows[r];
		while (row.length <= col) row.push(null);
		row[col] = c.v;
	}
	return { name: s.name, rows };
}

/** Excel's day number (days since 30.12.1899) → YYYY-MM-DD; null for a number that is no date of these years */
export function excelDate(n: number): string | null {
	if (!Number.isFinite(n) || n < 20000 || n > 80000) return null;
	return new Date(Date.UTC(1899, 11, 30) + Math.floor(n) * 864e5).toISOString().slice(0, 10);
}
