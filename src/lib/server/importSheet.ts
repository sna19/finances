import type Database from 'better-sqlite3';
import { CARRY_DEFAULT, signOf, type Section } from '../balance.js';
import { evalAmount } from '../money.js';
import { InputError } from './budget.js';
import { colName, colNum, type XCell, type XSheet } from './xlsx.js';

/**
 * Stage 3 — the owner's spreadsheet carried over. A sheet per month, named «MM-YYYY»; a sheet with a word before
 * the month is the second person's own. Two layouts are read:
 *  - «new» (2024 on): the balance block on top, then «לפי סוגי הוצאות» — group in A, category in B, plan in C,
 *    the fact two columns on; in the later months the second person's balance stands beside (columns I–M) and
 *    their card's purchases with a category of each below;
 *  - «middle» (2020-12 … 2024-01): «פירוט הוצאות» — category in B, plan in C, fact in E as a sum of the
 *    purchases written out to the right.
 * Older sheets have no stable layout and are left out. Nothing here knows a name, a card or a sum of the family.
 */

export interface ParsedCat {
	group: string | null;
	name: string;
	planExpr: string | null;
	plan: number | null;
	factExpr: string | null;
	fact: number | null;
}
export interface ParsedLine {
	section: Section;
	label: string;
	expr: string;
	amount: number;
	/** passed to the other person of the sheet: their income line of the same sum is this very money */
	transfer?: boolean;
}
export interface ParsedPart {
	cats: ParsedCat[];
	lines: ParsedLine[];
}
export interface ParsedMonth {
	month: string;
	sheet: string;
	format: 'new' | 'middle';
	/** the sheet's main block; null on a sheet that is the second person's own */
	main: ParsedPart | null;
	second: ParsedPart | null;
	warnings: string[];
}
/** A yearly expense from the sheet of future expenses: the month of the year, the name, the sum */
export interface ParsedFuture {
	due: string;
	name: string;
	amount: number;
	expr: string;
}
/** A trip from the sheet of trips: what was spent on each article, by the sheet's first person and the second */
export interface ParsedTrip {
	name: string;
	month: string;
	items: { article: string; second: boolean; amount: number }[];
}
export interface Parsed {
	months: ParsedMonth[];
	future: ParsedFuture[];
	trips: ParsedTrip[];
	/** shekels for a unit of the trips' currency, as the sheet keeps it */
	tripRate: number;
	skipped: { sheet: string; reason: string }[];
}

const SECTION: [RegExp, Section][] = [
	[/^כר[אט]י[שס]י אשראי/, 'cards'],
	[/^הוראות קבע/, 'standing'],
	[/^בנק$/, 'bank'],
	[/^אחרות$/, 'other'],
	[/^הכנסות/, 'income']
];
const END = /^(לפי אירועים|תשלומים|לבטל)/;
const txt = (c: XCell | undefined) => (typeof c?.v === 'string' ? c.v.replace(/\s+/g, ' ').trim() : '');
const num = (c: XCell | undefined) => (typeof c?.v === 'number' && Number.isFinite(c.v) ? c.v : null);
const agorot = (v: number) => Math.round(v * 100);

/** A formula that is plain arithmetic and gives the cell's own value — then it is the typed breakdown */
function exprOf(c: XCell | undefined, want: number): string {
	const plain = String(Math.round(want) / 100);
	const f = c?.f?.trim();
	if (!f || !/^[\d\s.+\-*/()]+$/.test(f)) return plain;
	if (evalAmount(f) === want) return f.replace(/\s+/g, '');
	// an expense written as «-(a+b)»: the same sum without its minus
	const inner = /^-\((.*)\)$/.exec(f)?.[1] ?? /^-([\d.]+)$/.exec(f)?.[1];
	return inner && evalAmount(inner) === want ? inner.replace(/\s+/g, '') : plain;
}

interface Grid {
	at: (col: string, row: number) => XCell | undefined;
	maxRow: number;
	find: (cols: string[], test: RegExp, from?: number) => { col: string; row: number } | null;
}
function grid(s: XSheet): Grid {
	let maxRow = 0;
	for (const ref of s.cells.keys()) maxRow = Math.max(maxRow, Number(/\d+$/.exec(ref)![0]));
	const at = (col: string, row: number) => s.cells.get(`${col}${row}`);
	return {
		at,
		maxRow,
		find(cols, test, from = 1) {
			for (let r = from; r <= maxRow; r++) for (const col of cols) if (test.test(txt(at(col, r)))) return { col, row: r };
			return null;
		}
	};
}

/** The balance block: labels in one column, amounts in another; a label without an amount names the section */
function balance(g: Grid, labelCol: string, amountCols: string[], from: number, to: number): ParsedLine[] {
	const count = (col: string) => {
		let n = 0;
		for (let r = from; r < to; r++) if (num(g.at(col, r)) !== null && !/INDIRECT|ADDRESS/i.test(g.at(col, r)?.f ?? '')) n++;
		return n;
	};
	const col = amountCols.reduce((best, c) => (count(c) > count(best) ? c : best), amountCols[0]);
	const out: ParsedLine[] = [];
	let section: Section = 'cards';
	for (let r = from; r < to; r++) {
		const label = txt(g.at(labelCol, r));
		const v = num(g.at(col, r));
		const head = SECTION.find(([re]) => re.test(label))?.[1];
		if (head && v === null) {
			section = head;
			continue;
		}
		if (!label || v === null || v === 0) continue;
		// the sheet keeps expenses negative; here the section gives the sign, a refund stays negative
		const amount = agorot(v * signOf(section));
		out.push({ section, label, amount, expr: exprOf(g.at(col, r), amount) });
	}
	return out;
}

/** Groups by the sheet's own sums in column A: «=SUM(E22:E29)» is a group's range; its name stands beside it */
function ranges(g: Grid, from: number, to: number, labelAfter: boolean) {
	const out: { a: number; b: number; col: string; name: string; sum: number | null }[] = [];
	for (let r = from; r < to; r++) {
		const c = g.at('A', r);
		const m = /^SUM\(([A-Z]+)(\d+):\1(\d+)\)$/i.exec(c?.f?.trim() ?? '');
		// the middle layout sums the plans (column C) beside the facts: those are not groups
		if (!m || (labelAfter && m[1].toUpperCase() === 'C')) continue;
		const [a, b] = [Number(m[2]), Number(m[3])];
		let name = txt(g.at('A', labelAfter ? r + 1 : r - 1));
		if (!name) for (let k = a; k <= b && !name; k++) name = txt(g.at('A', k));
		out.push({ a, b, col: m[1].toUpperCase(), name, sum: num(c) });
	}
	return out;
}

function categories(g: Grid, head: { row: number }, format: 'new' | 'middle', warnings: string[]): ParsedCat[] {
	// the block ends at the next heading — a row of those words that carries no numbers (a category can be named so)
	let end = g.maxRow + 1;
	for (let r = head.row + 1; r <= g.maxRow; r++) {
		if (!['A', 'B', 'G'].some((c) => END.test(txt(g.at(c, r))))) continue;
		if (['C', 'D', 'E', 'F'].some((c) => num(g.at(c, r)) !== null)) continue;
		end = r;
		break;
	}
	const to = Math.min(end, head.row + 90);
	const rs = ranges(g, head.row + 1, to, format === 'middle');
	const factCol = rs[0]?.col ?? 'E';
	// the earliest sheets of the new layout keep the fact in C and no plan at all
	const planCol = factCol === 'C' ? null : 'C';
	const cats: ParsedCat[] = [];
	const got = new Map<string, number>();
	let blank = 0;
	for (let r = head.row + 1; r < to && blank < 4; r++) {
		const name = txt(g.at('B', r));
		if (!name) {
			blank++;
			continue;
		}
		blank = 0;
		const planV = planCol ? num(g.at(planCol, r)) : null;
		const factC = g.at(factCol, r);
		const factV = num(factC);
		const plan = planV ? agorot(planV) : null;
		const fact = factV ? agorot(factV) : null;
		const range = rs.find((x) => r >= x.a && r <= x.b);
		let group = range?.name ?? '';
		// a row the sheet's sums forgot: the nearest group's name above it
		if (!range) for (let k = r; k > head.row && !group; k--) group = txt(g.at('A', k));
		if (range && fact) got.set(range.name, (got.get(range.name) ?? 0) + fact);
		if (plan === null && fact === null) continue;
		let factExpr = fact === null ? null : exprOf(factC, fact);
		if (fact !== null && format === 'middle') {
			// the purchases are written out to the right of the row: they are the breakdown
			const parts: number[] = [];
			for (let k = colNum('Q'); k < colNum('Q') + 120; k++) {
				const c = g.at(colName(k), r);
				if (c && c.f === null && typeof c.v === 'number' && c.v) parts.push(c.v);
			}
			if (parts.length > 1 && agorot(parts.reduce((s, x) => s + x, 0)) === fact) factExpr = parts.map((x) => String(Math.round(x * 100) / 100)).join('+');
		}
		cats.push({ group: group || null, name, plan, planExpr: plan === null || !planCol ? null : exprOf(g.at(planCol, r), plan), fact, factExpr });
	}
	for (const x of rs) if (x.sum !== null && x.name && Math.abs(agorot(x.sum) - (got.get(x.name) ?? 0)) > 100 && rs.filter((y) => y.name === x.name).length === 1) warnings.push(`${x.name}: ${Math.round(x.sum)} ≠ ${Math.round((got.get(x.name) ?? 0) / 100)}`);
	return cats;
}

/** The second person's purchases under the main blocks: shop, sum, category — summed by category */
function purchases(g: Grid, from: number): ParsedCat[] {
	const by = new Map<string, number[]>();
	let blank = 0;
	for (let r = from; r <= g.maxRow && blank < 4; r++) {
		const v = num(g.at('C', r));
		if (!txt(g.at('B', r)) || v === null) {
			blank++;
			continue;
		}
		blank = 0;
		const cat = txt(g.at('E', r)) || '—';
		by.set(cat, [...(by.get(cat) ?? []), v]);
	}
	return [...by].map(([name, list]) => {
		const fact = agorot(list.reduce((s, x) => s + x, 0));
		return { group: null, name, plan: null, planExpr: null, fact, factExpr: list.map((x) => String(Math.round(x * 100) / 100)).join('+') };
	});
}

const HE_MONTHS = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'];

/** The sheet «עתידי»: the months of a year down column A, under each — what falls due in it (name in B, sum in C) */
function future(sheets: XSheet[]): ParsedFuture[] {
	const s = sheets.find((x) => x.name.trim() === 'עתידי');
	if (!s) return [];
	const g = grid(s);
	const out: ParsedFuture[] = [];
	let due: string | null = null;
	for (let r = 1; r <= g.maxRow; r++) {
		const i = HE_MONTHS.indexOf(txt(g.at('A', r)));
		if (i >= 0) due = String(i + 1).padStart(2, '0');
		const name = txt(g.at('B', r));
		const v = num(g.at('C', r));
		if (due && name && v && v > 0) out.push({ due, name, amount: agorot(v), expr: exprOf(g.at('C', r), agorot(v)) });
	}
	return out;
}

/**
 * The sheet «תיירות»: a trip a row — a date in A, the name in B, the total in C, then a column an article (their
 * names in row 2); a row under a trip without a name is the second person's part. Sums beyond the named columns
 * are single purchases: they go to one last article. A trip with a total only keeps the total.
 */
function tripsOf(sheets: XSheet[]): { trips: ParsedTrip[]; tripRate: number } {
	const s = sheets.find((x) => x.name.trim() === 'תיירות');
	if (!s) return { trips: [], tripRate: 0 };
	const g = grid(s);
	const first = colNum('M');
	const heads = new Map<number, string>();
	for (let c = first; c < first + 40; c++) {
		const h = txt(g.at(colName(c), 2));
		if (h) heads.set(c, h);
	}
	const lastHead = Math.max(first - 1, ...heads.keys());
	const trips: ParsedTrip[] = [];
	let cur: ParsedTrip | null = null;
	for (let r = 3; r <= g.maxRow; r++) {
		const name = txt(g.at('B', r));
		const a = g.at('A', r)?.v;
		if (name) {
			let month = '';
			// a spreadsheet date (days from 1899-12-30), or «4.23» — April 2023
			if (typeof a === 'number' && a > 20000) month = new Date(Date.UTC(1899, 11, 30) + a * 86_400_000).toISOString().slice(0, 7);
			else if (typeof a === 'number' && a > 0 && a < 13) month = `20${String(Math.round((a % 1) * 100)).padStart(2, '0')}-${String(Math.floor(a)).padStart(2, '0')}`;
			cur = month ? { name, month, items: [] } : null;
			if (cur) trips.push(cur);
		} else if (!cur || r > g.maxRow) continue;
		if (!cur) continue;
		const second = !name;
		let other = 0;
		let any = false;
		for (let c = first; c < first + 80; c++) {
			const v = num(g.at(colName(c), r));
			if (!v) continue;
			any = true;
			if (c <= lastHead && heads.has(c)) cur.items.push({ article: heads.get(c)!, second, amount: agorot(v) });
			else other += v;
		}
		if (other) cur.items.push({ article: '…', second, amount: agorot(other) });
		const total = num(g.at('C', r));
		if (!any && !second && total) cur.items.push({ article: 'סה״כ', second, amount: agorot(total) });
		// a nameless row without numbers ends the trip's rows
		if (second && !any) cur = null;
	}
	return { trips: trips.filter((t) => t.items.length), tripRate: num(g.at('B', 1)) ?? 0 };
}

export function parseWorkbook(sheets: XSheet[]): Parsed {
	const out: Parsed = { months: [], future: future(sheets), ...tripsOf(sheets), skipped: [] };
	for (const s of sheets) {
		const m = /^(.*?)\s*(\d\d)-(\d{4})$/.exec(s.name.trim());
		if (!m) continue; // not a month's sheet: summaries, plans, trips
		const month = `${m[3]}-${m[2]}`;
		const own = m[1].trim();
		if (/^copy/i.test(own)) {
			out.skipped.push({ sheet: s.name.trim(), reason: 'copy' });
			continue;
		}
		const g = grid(s);
		const warnings: string[] = [];
		const headNew = g.find(['A', 'B'], /^לפי סוגי הוצאות/);
		const headMid = headNew ? null : g.find(['B'], /^פירוט הוצאות/);
		const head = headNew ?? headMid;
		if (!head) {
			out.skipped.push({ sheet: s.name.trim(), reason: 'old' });
			continue;
		}
		const format = headNew ? 'new' : 'middle';
		const part: ParsedPart = { cats: categories(g, head, format, warnings), lines: [] };
		let second: ParsedPart | null = null;
		if (format === 'new') {
			const bal = g.find(['A', 'B'], /^מאזן/);
			const stop = Math.min(head.row, g.find(['A', 'B'], /^לפי אירועים/)?.row ?? head.row);
			if (bal && bal.row < stop) part.lines = balance(g, 'B', ['C', 'E'], bal.row + 1, stop);
			// the second person beside: their balance in I–M, their purchases under «כרטיס …» in column A
			const bal2 = g.find(['I', 'J'], /^מאזן/);
			const buy = g.find(['A'], /^כרטיס/, head.row);
			if (bal2 || buy) {
				const stop2 = g.find(['I', 'J'], /^לפי אירועים/, bal2?.row ?? 1)?.row ?? head.row;
				second = { lines: bal2 ? balance(g, 'J', ['L', 'K'], bal2.row + 1, stop2) : [], cats: buy ? purchases(g, buy.row) : [] };
			}
		}
		out.months.push(own ? { month, sheet: s.name.trim(), format, main: null, second: part, warnings } : { month, sheet: s.name.trim(), format, main: part, second, warnings });
	}
	out.months.sort((a, b) => b.month.localeCompare(a.month));
	out.months.forEach(linkTransfers);
	return out;
}

/**
 * A sheet is made by copying the last one, and a month that was never filled keeps the old numbers. Going from the
 * oldest: facts or balance lines that repeat the month before to the agora are a copy, not a month — they are
 * dropped (the plan stays) and the month says so.
 */
/** the facts of a month as one text, whatever their order: two months with the same text carry the same numbers */
export const sigCats = (p: ParsedPart) =>
	p.cats.some((c) => c.fact)
		? p.cats
				.filter((c) => c.fact)
				.map((c) => `${c.name}=${c.fact}`)
				.sort()
				.join('|')
		: '';
export const sigLines = (p: ParsedPart) => (p.lines.length >= 3 ? p.lines.map((l) => `${l.label}=${l.amount}`).join('|') : '');

/**
 * Money one of the two passes to the other stands on a sheet twice: an expense of one, an income of the other,
 * the same sum to the agora. Such a pair is one transfer: the expense is marked, the income line goes — the app
 * shows it there by itself, and the family's total does not count it. Sums under 100 are too easy to coincide.
 */
function linkTransfers(m: ParsedMonth) {
	if (!m.main || !m.second) return;
	for (const [from, to] of [[m.main, m.second], [m.second, m.main]] as const) {
		for (const l of from.lines) {
			if (l.section === 'income' || l.section === 'start' || l.section === 'cards' || l.amount < 10000) continue;
			const i = to.lines.findIndex((x) => x.section === 'income' && x.amount === l.amount && !x.transfer);
			if (i < 0) continue;
			l.transfer = true;
			to.lines.splice(i, 1);
		}
	}
}

export function dropCopies(months: ParsedMonth[]) {
	for (const who of ['main', 'second'] as const) {
		let prevCats = '';
		let prevLines = '';
		let from = '';
		for (const m of [...months].reverse()) {
			const p = m[who];
			if (!p) continue;
			const [c, l] = [sigCats(p), sigLines(p)];
			if (c && c === prevCats) {
				p.cats = p.cats.filter((x) => x.plan !== null).map((x) => ({ ...x, fact: null, factExpr: null }));
				m.warnings.push(`copy:${who}:cats:${from}`);
			} else if (c) [prevCats, from] = [c, m.month];
			if (l && l === prevLines) {
				p.lines = [];
				m.warnings.push(`copy:${who}:lines:${from}`);
			} else if (l) prevLines = l;
		}
	}
}

export interface ImportStats {
	months: number;
	categories: number;
	cells: number;
	lines: number;
	/** yearly future expenses, taken only when the app has none yet */
	goals: number;
	/** trips, taken only when the app has none yet */
	trips: number;
	/** a person's month that already had numbers here was left as it is */
	kept: number;
	/** a person's month whose facts already stand in another month of the app: a copy, its facts were not taken */
	copies: number;
}

/**
 * Writes what was read. A person's month that already has categories' numbers (or balance lines) in the app is not
 * touched. Categories are found by name inside their group or made; the tree follows the latest month, and the
 * categories that the latest month no longer has go to the archive — they stay in their months and in the report.
 */
export function applyImport(db: Database.Database, parsed: Parsed, mainId: number, secondId: number): ImportStats {
	for (const id of [mainId, secondId]) if (!db.prepare('select 1 from people where id = ?').get(id)) throw new InputError('Нет такого человека');
	if (mainId === secondId) throw new InputError('Нужны два разных человека');
	const stats: ImportStats = { months: 0, categories: 0, cells: 0, lines: 0, goals: 0, trips: 0, kept: 0, copies: 0 };
	const findCat = db.prepare('select id from categories where person_id = ? and name = ? and is_group = ? and parent_id is ?');
	const addCat = db.prepare('insert into categories (person_id, parent_id, is_group, name, sort_order) values (?, ?, ?, ?, (select coalesce(max(sort_order), 0) + 1 from categories))');
	const made = new Set<number>();
	const idOf = (pid: number, name: string, isGroup: boolean, parent: number | null) => {
		const have = findCat.get(pid, name, isGroup ? 1 : 0, parent) as { id: number } | undefined;
		if (have) return have.id;
		const id = Number(addCat.run(pid, parent, isGroup ? 1 : 0, name).lastInsertRowid);
		made.add(id);
		if (!isGroup) stats.categories++;
		return id;
	};
	const hasCells = db.prepare('select 1 from category_months m join categories c on c.id = m.category_id where m.month = ? and c.person_id = ? limit 1');
	const hasLines = db.prepare('select 1 from lines where month = ? and person_id = ? limit 1');
	const putCell = db.prepare('insert or replace into category_months (category_id, month, plan_expr, plan, fact_expr, fact) values (?, ?, ?, ?, ?, ?)');
	const putLine = db.prepare(`insert into lines (month, person_id, section, label, expr, amount, carry, sort_order, transfer_to, account_id) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
	// the cards of each person's latest month become their cards in the app (when a card of that name is not there yet)
	const findAcc = db.prepare(`select id from accounts where person_id = ? and name = ? and kind = 'card'`);
	const addAcc = db.prepare(`insert into accounts (person_id, kind, name, sort_order) values (?, 'card', ?, (select coalesce(max(sort_order), 0) + 1 from accounts))`);
	const carded = new Set<number>();
	/**
	 * The facts each month of a person already carries in the app, as `sigCats` writes them. A sheet whose facts
	 * are to the agora those of another month already here is a copy of that month (the owner copies a sheet to
	 * start the next one): its plan is taken, its facts are not — or the same purchases would be counted twice.
	 */
	const known = new Map<number, Map<string, string>>();
	const knownOf = (pid: number) => {
		let m = known.get(pid);
		if (m) return m;
		m = new Map();
		const rows = db
			.prepare(`select m.month, c.name, m.fact from category_months m join categories c on c.id = m.category_id where c.person_id = ? and m.fact is not null and m.fact <> 0`)
			.all(pid) as { month: string; name: string; fact: number }[];
		const by = new Map<string, string[]>();
		for (const r of rows) by.set(r.month, [...(by.get(r.month) ?? []), `${r.name}=${r.fact}`]);
		for (const [month, list] of by) m.set(list.sort().join('|'), month);
		known.set(pid, m);
		return m;
	};
	db.transaction(() => {
		// newest first: the tree takes the order of the latest month
		for (const mo of parsed.months) {
			let any = false;
			for (const [pid, part] of [[mainId, mo.main], [secondId, mo.second]] as const) {
				if (!part) continue;
				if (part.cats.length) {
					if (hasCells.get(mo.month, pid)) stats.kept++;
					else {
						const sig = sigCats(part);
						const twin = sig ? knownOf(pid).get(sig) : undefined;
						let cats = part.cats;
						if (twin && twin !== mo.month) {
							cats = cats.filter((c) => c.plan !== null).map((c) => ({ ...c, fact: null, factExpr: null }));
							stats.copies++;
						} else if (sig) knownOf(pid).set(sig, mo.month);
						for (const c of cats) {
							const parent = c.group ? idOf(pid, c.group, true, null) : null;
							const id = idOf(pid, c.name, false, parent);
							putCell.run(id, mo.month, c.planExpr, c.plan, c.factExpr, c.fact);
							stats.cells++;
						}
						any = any || cats.length > 0;
					}
				}
				if (part.lines.length) {
					if (hasLines.get(mo.month, pid)) stats.kept++;
					else {
						const first = !carded.has(pid) && part.lines.some((l) => l.section === 'cards');
						if (first) carded.add(pid);
						part.lines.forEach((l, i) => {
							let acc: number | null = null;
							if (first && l.section === 'cards') acc = (findAcc.get(pid, l.label) as { id: number } | undefined)?.id ?? Number(addAcc.run(pid, l.label).lastInsertRowid);
							putLine.run(mo.month, pid, l.section, l.label, l.expr, l.amount, CARRY_DEFAULT[l.section], i + 1, l.transfer ? (pid === mainId ? secondId : mainId) : null, acc);
						});
						stats.lines += part.lines.length;
						any = true;
					}
				}
			}
			if (any) stats.months++;
		}
		if (parsed.future.length && !db.prepare('select 1 from goals limit 1').get()) {
			const add = db.prepare(`insert into goals (person_id, name, kind, due, amount_expr, amount, sort_order) values (?, ?, 'yearly', ?, ?, ?, ?)`);
			parsed.future.forEach((f, i) => add.run(mainId, f.name, f.due, f.expr, f.amount, i + 1));
			stats.goals = parsed.future.length;
		}
		if (parsed.trips.length && !db.prepare('select 1 from trips limit 1').get()) {
			const addTrip = db.prepare(`insert into trips (name, month, currency, rate) values (?, ?, 'EUR', ?)`);
			const addArt = db.prepare('insert into trip_articles (trip_id, name, sort_order) values (?, ?, ?)');
			const addFact = db.prepare(
				`insert into trip_facts (article_id, person_id, ils_expr, ils) values (?, ?, ?, ?)
				 on conflict (article_id, person_id) do update set ils = trip_facts.ils + excluded.ils, ils_expr = trip_facts.ils_expr || '+' || excluded.ils_expr`
			);
			for (const t of parsed.trips) {
				const id = Number(addTrip.run(t.name, t.month, parsed.tripRate).lastInsertRowid);
				const arts = new Map<string, number>();
				for (const it of t.items) {
					if (!arts.has(it.article)) arts.set(it.article, Number(addArt.run(id, it.article, arts.size + 1).lastInsertRowid));
					addFact.run(arts.get(it.article), it.second ? secondId : mainId, String(it.amount / 100), it.amount);
				}
			}
			stats.trips = parsed.trips.length;
		}
		// the tree follows the person's latest month in the app — carried over now or there before; what was
		// made now and that month does not have goes to the archive (it stays in its months and in the report)
		const archive = db.prepare(`update categories set archived_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') where id = ?`);
		const inLatest = new Map<number, Set<number>>();
		const latestOf = (pid: number) => {
			let ids = inLatest.get(pid);
			if (ids) return ids;
			const rows = db
				.prepare(
					`select c.id, c.parent_id as parent from category_months m join categories c on c.id = m.category_id
					  where c.person_id = ? and m.month = (select max(m2.month) from category_months m2 join categories c2 on c2.id = m2.category_id where c2.person_id = ?)`
				)
				.all(pid, pid) as { id: number; parent: number | null }[];
			ids = new Set(rows.flatMap((r) => (r.parent ? [r.id, r.parent] : [r.id])));
			inLatest.set(pid, ids);
			return ids;
		};
		for (const id of made) {
			const pid = (db.prepare('select person_id as p from categories where id = ?').get(id) as { p: number }).p;
			if (!latestOf(pid).has(id)) archive.run(id);
		}
	})();
	return stats;
}
