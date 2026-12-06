import { excelDate, type Table, type Value } from './xlsx.js';

/**
 * A card's statement read from its tables (6.12.2026, the month's end: «у каждой кредитки свой формат; формат нужно
 * запомнить; формат может поменяться»). Nothing here knows about the family's budget: a table goes in, the lines of
 * the statement come out, with what the head of the sheet says (the card, the day it is charged, the total).
 *
 * A format is known by its signature — the headings of its table — not by the card: one issuer's cards share it.
 * Its description is a map «what the column holds → which column». The headings are recognised by their words;
 * a table whose headings are not recognised is described once by the owner (the columns' wizard) and remembered.
 */

/** what a column holds */
export type Role = 'date' | 'charged' | 'merchant' | 'deal' | 'amount' | 'currency' | 'dealCurrency' | 'card' | 'notes' | 'kind' | 'branch';
export const ROLES: Role[] = ['date', 'merchant', 'amount', 'charged', 'deal', 'currency', 'dealCurrency', 'card', 'notes', 'kind', 'branch'];
/** without these a table cannot be read */
export const NEEDED: Role[] = ['date', 'merchant', 'amount'];
export type Mapping = Partial<Record<Role, number>>;

/** a format as it is remembered: in which row its headings stand (from 0) and what each column holds */
export interface Format {
	head: number;
	map: Mapping;
}

/** The words of a heading that say what its column holds, tried in this order (the first that fits wins). */
const HEADS: [Role, RegExp][] = [
	['charged', /תאריך\s*ה?חיוב|charge\s*date|billing\s*date/i],
	['date', /תאריך|date/i],
	['dealCurrency', /מטבע\s*(ה?עי?סקה|מקור)|original\s*currency/i],
	['currency', /מטבע|currency/i],
	['deal', /סכום\s*(ה?עי?סקה|מקורי)|original\s*amount|transaction\s*amount/i],
	['amount', /סכום|amount|charged/i],
	['merchant', /בית\s*ה?עסק|שם\s*ה?עסק|merchant|description/i],
	['card', /ספרות|כרטיס|card/i],
	['kind', /סוג\s*(ה?עי?סקה)?|type/i],
	['branch', /קטגוריה|ענף|category/i],
	['notes', /הערות|פירוט|notes?|details/i]
];

const text = (v: Value) => (v === null ? '' : String(v)).replace(/\s+/g, ' ').trim();
/** a heading as it enters the signature: its words only */
const headWords = (v: Value) => text(v).replace(/["'״׳]/g, '');

/** The columns a row of headings names; a heading is given to the first role that fits and is still free. */
export function mapHeads(row: Value[]): Mapping {
	const map: Mapping = {};
	row.forEach((v, i) => {
		const h = headWords(v);
		if (!h) return;
		const hit = HEADS.find(([role, re]) => map[role] === undefined && re.test(h));
		if (hit) map[hit[0]] = i;
	});
	if (map.amount === undefined && map.deal !== undefined) [map.amount, map.deal] = [map.deal, undefined];
	return map;
}
const readable = (m: Mapping) => NEEDED.every((r) => m[r] !== undefined);

/** The signature of a table: its headings, in order */
export const signatureOf = (row: Value[]) => row.map(headWords).join('|').replace(/\|+$/, '');

/** The row of a table's headings: the first of its first 30 rows whose headings name what is needed */
export function findHead(t: Table): number {
	for (let r = 0; r < Math.min(t.rows.length, 30); r++) if (readable(mapHeads(t.rows[r] ?? []))) return r;
	return -1;
}

/** A day written in any of the ways the issuers write it → YYYY-MM-DD */
export function readDate(v: Value): string | null {
	if (typeof v === 'number') return excelDate(v);
	const s = text(v);
	let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
	if (m) return `${m[1]}-${m[2]}-${m[3]}`;
	m = /(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})/.exec(s);
	if (!m) return null;
	const [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3].length === 2 ? `20${m[3]}` : m[3])];
	if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
	return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** The currency a symbol or a word names */
export function readCurrency(v: Value): string | null {
	const s = text(v);
	if (/₪|ש"?ח|שקל|ILS|NIS/i.test(s)) return 'ILS';
	if (/\$|דולר|USD/i.test(s)) return 'USD';
	if (/€|אירו|יורו|EUR/i.test(s)) return 'EUR';
	if (/£|GBP|ליש"ט/i.test(s)) return 'GBP';
	return null;
}

/** A sum as written — a number, «4858.00 ₪», «1,648.27», «12.5-» — in hundredths, with its currency when it says one */
export function readMoney(v: Value): { value: number; currency: string | null } | null {
	if (typeof v === 'number') return Number.isFinite(v) ? { value: Math.round(v * 100), currency: null } : null;
	const s = text(v);
	const m = /(-?)\s*(\d[\d,]*(?:\.\d+)?)\s*(-?)/.exec(s.replace(/[−–]/g, '-'));
	if (!m) return null;
	const n = Number(m[2].replace(/,/g, ''));
	if (!Number.isFinite(n)) return null;
	return { value: Math.round((m[1] || m[3] ? -n : n) * 100), currency: readCurrency(s) };
}

/** A payment of a deal paid in parts: «5 מ - 10», «תשלום 4 מתוך 5»; the deal's whole sum when the note says it */
export function readPart(s: string): { n: number; of: number; total: number | null } | null {
	const m = /(\d+)\s*מ\s*-\s*(\d+)/.exec(s) ?? /תשלום\s*(\d+)\s*מתוך\s*(\d+)/.exec(s) ?? /payment\s*(\d+)\s*(?:of|\/)\s*(\d+)/i.exec(s);
	if (!m) return null;
	const [n, of] = [Number(m[1]), Number(m[2])];
	if (!n || !of || n > of) return null;
	const t = /סכום\s*העי?סקה\s*(-?[\d.,]+)/.exec(s);
	return { n, of, total: t ? (readMoney(t[1])?.value ?? null) : null };
}
/** a note without what was read out of it */
const cleanNote = (s: string) =>
	s
		.replace(/\(?\s*סכום\s*העי?סקה\s*-?[\d.,]+\s*(ש"?ח|₪)?\s*\)?/g, '')
		.replace(/(\d+)\s*מ\s*-\s*(\d+)|תשלום\s*\d+\s*מתוך\s*\d+/g, '')
		.replace(/\s+/g, ' ')
		.trim();

/** A line of a statement */
export interface Line {
	sheet: string;
	/** the row in the sheet, from 1 */
	row: number;
	/** the card's last four digits */
	card: string | null;
	/** the day of the purchase */
	date: string;
	/** the day it is charged: the row's own, or the statement's */
	charged: string | null;
	merchant: string;
	note: string;
	/** what the card charges, in hundredths of `currency` */
	amount: number;
	currency: string;
	/** the deal as it was made, when the statement says it */
	deal: number | null;
	dealCurrency: string | null;
	/** regular | parts (paid in parts) | standing (a standing order) | refund (money back) */
	kind: 'regular' | 'parts' | 'standing' | 'refund';
	part: { n: number; of: number; total: number | null } | null;
	/** what the issuer calls the kind of the business, when it says */
	branch: string | null;
}

/** A sheet read: its format, what its head says, its lines */
export interface Sheet {
	sheet: string;
	signature: string;
	heads: string[];
	format: Format;
	/** the card the head names (a line may name its own) */
	card: string | null;
	/** the day the head says the statement is charged */
	charged: string | null;
	/** the statement's own total and its currency, when it says one */
	total: number | null;
	totalCurrency: string | null;
	lines: Line[];
}

/** A sheet that is not read: its first rows, for the columns' wizard */
export interface Unread {
	sheet: string;
	sample: string[][];
	/** the format it was taken for, when the headings were found but what is needed was not */
	signature: string | null;
}

const CHARGED = /(?:תאריך\s*ה?חיוב|לחיוב\s*ב-?)\s*:?\s*(\d{1,2}[./-]\d{1,2}[./-]\d{2,4})/;
const CARD = [/כרטיס\s*:?\s*(\d{4})\b/, /המסתיים\s*ב-?\s*(\d{4})/, /^(\d{4})-/, /ending\s*(?:in\s*)?(\d{4})/i];
const TOTAL = [/סה"?כ[^:]*:\s*(-?[\d,]+(?:\.\d+)?)/, /לחיוב\s*ב-?[\d./-]+\s*:\s*(-?[\d,]+(?:\.\d+)?)/];

/** What the rows around the table say: the card, the day of charge, the total */
function headOf(rows: Value[][], head: number, last: number) {
	const out = { card: null as string | null, charged: null as string | null, total: null as number | null, totalCurrency: null as string | null };
	const seen = new Set<string>();
	const lines = [...rows.slice(0, head), ...rows.slice(last + 1)].flatMap((r) => (r ?? []).map(text)).filter((s) => s && !seen.has(s) && seen.add(s));
	for (const s of lines) {
		out.charged ??= readDate(CHARGED.exec(s)?.[1] ?? null);
		if (!out.card) for (const re of CARD) out.card ??= re.exec(s)?.[1] ?? null;
		if (out.total === null)
			for (const re of TOTAL) {
				const m = re.exec(s);
				if (m) {
					out.total = readMoney(m[1])?.value ?? null;
					out.totalCurrency = readCurrency(s) ?? 'ILS';
					break;
				}
			}
	}
	// «סך הכל» in a row of its own, the sum in the row under it
	if (out.total === null)
		for (let r = last + 1; r < rows.length; r++) {
			if (!/^סך\s*הכל|^סה"?כ$/.test(text(rows[r]?.[0] ?? null))) continue;
			const near = [...(rows[r] ?? []).slice(1), ...(rows[r + 1] ?? [])].map((v) => readMoney(v)).find((x) => x !== null);
			if (near) [out.total, out.totalCurrency] = [near.value, near.currency ?? 'ILS'];
			break;
		}
	return out;
}

/** Reads one table by a format: given, or found by its headings */
export function readSheet(t: Table, known?: (signature: string) => Format | null): Sheet | Unread {
	const sample = () => t.rows.slice(0, 12).map((r) => (r ?? []).map(text));
	let head = -1;
	let format: Format | null = null;
	for (let r = 0; r < Math.min(t.rows.length, 30) && !format; r++) {
		const f = known?.(signatureOf(t.rows[r] ?? []));
		if (f && f.head === r) format = f;
	}
	if (!format) {
		head = findHead(t);
		if (head < 0) return { sheet: t.name, sample: sample(), signature: null };
		format = { head, map: mapHeads(t.rows[head]) };
	}
	head = format.head;
	const m = format.map;
	const at = (row: Value[], role: Role) => (m[role] === undefined ? null : (row[m[role]!] ?? null));
	const lines: Line[] = [];
	let last = head;
	for (let r = head + 1; r < t.rows.length; r++) {
		const row = t.rows[r] ?? [];
		const date = readDate(at(row, 'date'));
		const merchant = text(at(row, 'merchant'));
		const money = readMoney(at(row, 'amount'));
		if (!date || !merchant || !money) continue;
		last = r;
		const notes = text(at(row, 'notes'));
		const kindText = text(at(row, 'kind'));
		const deal = readMoney(at(row, 'deal'));
		let part = readPart(`${notes} ${kindText}`);
		if (part && part.total === null && deal) part = { ...part, total: deal.value };
		const cardCell = text(at(row, 'card'));
		lines.push({
			sheet: t.name,
			row: r + 1,
			card: /\d{4}/.exec(cardCell)?.[0] ?? null,
			date,
			charged: readDate(at(row, 'charged')),
			merchant,
			note: cleanNote(notes),
			amount: money.value,
			currency: readCurrency(at(row, 'currency')) ?? money.currency ?? 'ILS',
			deal: deal?.value ?? null,
			dealCurrency: readCurrency(at(row, 'dealCurrency')) ?? deal?.currency ?? null,
			kind: money.value < 0 || /ביטול|זיכוי/.test(notes) ? 'refund' : /הוראת\s*קבע|standing/i.test(kindText) ? 'standing' : part ? 'parts' : 'regular',
			part,
			branch: text(at(row, 'branch')) || null
		});
	}
	const h = headOf(t.rows, head, last);
	for (const l of lines) {
		l.card ??= h.card;
		l.charged ??= h.charged;
	}
	if (!lines.length && !readable(m)) return { sheet: t.name, sample: sample(), signature: signatureOf(t.rows[head] ?? []) };
	return { sheet: t.name, signature: signatureOf(t.rows[head] ?? []), heads: (t.rows[head] ?? []).map(text), format, ...h, lines };
}

export const isUnread = (s: Sheet | Unread): s is Unread => !('lines' in s);
