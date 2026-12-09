import type Database from 'better-sqlite3';
import { readXlsx, tableOf } from '../import/xlsx.js';
import { isUnread, readSheet, type Format, type Line } from '../import/statement.js';
import { fingerprints, merchantKey, partKey, repeatKey } from '../import/keys.js';
import { matchRule, type Rule } from '../import/rules.js';
import { boiUrl, parseBoi, rateOn } from '../import/rates.js';
import { addMonths, budgetMonth, isMonth, periodOf } from '../money.js';
import { billOf, OPEN_PARTS, THRESHOLDS, type BillGap, type CardSum, type GapLine, type Conflict, type FileInfo, type Future, type Part, type Preview, type Row, type Thresholds } from '../statements.js';
import { addLine, editLine, getPeriod, InputError, listPeople } from './budget.js';
import { listCategories } from './frame.js';
import { refact, saveExpense } from './expenses.js';
import { assertOpen, monthState } from './months.js';

/**
 * The month's statements on the server (6.12.2026, the spec «Финансы — конец месяца»): the files of the cards are read
 * into the month's import, the preview says where each line stands, the owner answers what is not certain, and
 * «Записать» turns the lines into the month's records. Nothing is in the month before that; the import is undone
 * as a whole.
 */

const NOW = `strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`;

export function getThresholds(db: Database.Database): Thresholds {
	const r = db.prepare(`select value from settings where key = 'statements'`).get() as { value: string } | undefined;
	try {
		return { ...THRESHOLDS, ...(r ? JSON.parse(r.value) : {}) };
	} catch {
		return THRESHOLDS;
	}
}

/** A day as the family's month counts it */
const dayOf = (s: string) => {
	const [y, m, d] = s.split('-').map(Number);
	return new Date(y, m - 1, d);
};
const shiftDay = (s: string, days: number) => new Date(Date.parse(`${s}T00:00:00Z`) + days * 864e5).toISOString().slice(0, 10);

interface ImportRow {
	id: number;
	importId: number;
	file: string;
	sheet: string;
	row: number;
	card: string | null;
	date: string;
	charged: string | null;
	merchant: string;
	key: string;
	note: string;
	amount: number;
	currency: string;
	rate: number | null;
	deal: number | null;
	dealCurrency: string | null;
	kind: Row['kind'];
	partN: number | null;
	partOf: number | null;
	partTotal: number | null;
	branch: string | null;
	fingerprint: string;
	categoryId: number | null;
	month: string | null;
	decision: 'take' | 'skip' | null;
	futures: number;
	expenseId: number | null;
	/** a written line: its record's category now (it may have been moved since) */
	expenseCat: number | null;
}
const ROW = `select id, import_id as importId, file, sheet, row, card, date, charged, merchant, key, note, amount, currency, rate, deal,
	deal_currency as dealCurrency, kind, part_n as partN, part_of as partOf, part_total as partTotal, branch, fingerprint,
	category_id as categoryId, month, decision, futures, expense_id as expenseId,
	(select e.category_id from expenses e where e.id = import_rows.expense_id) as expenseCat from import_rows`;

const importOf = (db: Database.Database, month: string) =>
	db.prepare('select id, files, written_at as writtenAt from imports where month = ?').get(month) as { id: number; files: string; writtenAt: string | null } | undefined;

/** ILS for a line: its own sum, or the foreign sum at its rate */
const shekels = (r: { amount: number; currency: string; rate: number | null }) => (r.currency === 'ILS' ? r.amount : r.rate ? Math.round(r.amount * r.rate) : null);

// —— rates ——

export type Fetch = (url: string) => Promise<string>;
export const fetchText: Fetch = async (url) => {
	const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
	if (!res.ok) throw new Error(`HTTP ${res.status}`);
	return res.text();
};

/** The rates of the days asked, read from the Bank of Israel once and kept; a day it does not answer stays without */
async function ratesFor(db: Database.Database, need: { currency: string; date: string }[], get: Fetch) {
	const by = new Map<string, string[]>();
	for (const n of need) by.set(n.currency, [...(by.get(n.currency) ?? []), n.date]);
	for (const [currency, dates] of by) {
		const have = db.prepare('select date, rate from fx_rates where currency = ?').all(currency) as { date: string; rate: number }[];
		const missing = dates.filter((d) => rateOn(have, d) === null);
		if (!missing.length) continue;
		const from = shiftDay([...missing].sort()[0], -10);
		const to = [...missing].sort().at(-1)!;
		try {
			const rows = parseBoi(await get(boiUrl(currency, from, to)));
			const put = db.prepare('insert into fx_rates (currency, date, rate) values (?, ?, ?) on conflict do update set rate = excluded.rate');
			db.transaction(() => rows.forEach((r) => put.run(currency, r.date, r.rate)))();
		} catch {
			/* no rate now: the line asks for one */
		}
	}
	return (currency: string, date: string) => rateOn(db.prepare('select date, rate from fx_rates where currency = ?').all(currency) as { date: string; rate: number }[], date);
}

// —— files ——

/**
 * A file added to the month's import: its sheets read by the formats known (a new one recognised by its headings is
 * remembered), each line stored once — the same file again adds nothing.
 */
export async function addFile(db: Database.Database, month: unknown, name: string, data: Uint8Array, get: Fetch = fetchText): Promise<FileInfo> {
	if (!isMonth(month)) throw new InputError('month must be YYYY-MM');
	assertOpen(db, month);
	let tables;
	try {
		tables = readXlsx(data).map(tableOf);
	} catch {
		throw new InputError('Файл не читается как .xlsx');
	}
	const formats = new Map(
		(db.prepare('select signature, format from import_formats').all() as { signature: string; format: string }[]).map((f) => [f.signature, JSON.parse(f.format) as Format])
	);
	const info: FileInfo = { name, sheets: [], unread: [] };
	const lines: Line[] = [];
	for (const t of tables) {
		if (!t.rows.length) continue;
		const s = readSheet(t, (sig) => formats.get(sig) ?? null);
		if (isUnread(s)) {
			info.unread.push(s);
			continue;
		}
		if (!formats.has(s.signature)) {
			db.prepare('insert into import_formats (signature, format) values (?, ?) on conflict do nothing').run(s.signature, JSON.stringify(s.format));
			formats.set(s.signature, s.format);
		}
		db.prepare(`update import_formats set used_at = ${NOW} where signature = ?`).run(s.signature);
		info.sheets.push({ sheet: s.sheet, signature: s.signature, card: s.card ?? s.lines.find((l) => l.card)?.card ?? null, charged: s.charged, total: s.total, totalCurrency: s.totalCurrency, lines: s.lines.length, again: 0 });
		lines.push(...s.lines);
	}
	if (!info.sheets.length && !info.unread.length) throw new InputError('В файле нет таблицы выписки');
	const rate = await ratesFor(
		db,
		lines.filter((l) => l.currency !== 'ILS').map((l) => ({ currency: l.currency, date: l.charged ?? l.date })),
		get
	);
	const fps = fingerprints(lines);
	db.transaction(() => {
		db.prepare('insert into imports (month) values (?) on conflict (month) do nothing').run(month);
		const imp = importOf(db, month)!;
		const has = db.prepare('select 1 from import_rows where import_id = ? and fingerprint = ?');
		const put = db.prepare(`insert into import_rows (import_id, file, sheet, row, card, date, charged, merchant, key, note, amount, currency, rate, deal,
			deal_currency, kind, part_n, part_of, part_total, branch, fingerprint) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
		lines.forEach((l, i) => {
			if (has.get(imp.id, fps[i])) {
				info.sheets.find((s) => s.sheet === l.sheet)!.again++;
				return;
			}
			put.run(imp.id, name, l.sheet, l.row, l.card, l.date, l.charged, l.merchant, merchantKey(l), l.note, l.amount, l.currency,
				l.currency === 'ILS' ? null : rate(l.currency, l.charged ?? l.date), l.deal, l.dealCurrency, l.kind, l.part?.n ?? null, l.part?.of ?? null,
				l.part?.total ?? null, l.branch, fps[i]);
		});
		const files = (JSON.parse(imp.files) as FileInfo[]).filter((f) => f.name !== name);
		db.prepare('update imports set files = ? where id = ?').run(JSON.stringify([...files, info]), imp.id);
	})();
	return info;
}

/** A file taken out of the import: its lines not written yet go, the written ones stay */
export function removeFile(db: Database.Database, month: string, name: string) {
	const imp = importOf(db, month);
	if (!imp) return;
	db.transaction(() => {
		db.prepare('delete from import_rows where import_id = ? and file = ? and expense_id is null').run(imp.id, name);
		const files = (JSON.parse(imp.files) as FileInfo[]).filter((f) => f.name !== name);
		db.prepare('update imports set files = ? where id = ?').run(JSON.stringify(files), imp.id);
	})();
}

/** A format described by the owner (the columns' wizard): the next time its file is read by it */
export function saveFormat(db: Database.Database, b: Record<string, unknown>) {
	const sig = typeof b.signature === 'string' ? b.signature : '';
	const f = b.format as Format | undefined;
	if (!sig || !f || !Number.isInteger(f.head) || typeof f.map !== 'object') throw new InputError('Опишите колонки таблицы');
	for (const k of ['date', 'merchant', 'amount'] as const) if (!Number.isInteger(f.map[k])) throw new InputError('Нужны дата покупки, магазин и сумма списания');
	db.prepare('insert into import_formats (signature, format, name) values (?, ?, ?) on conflict (signature) do update set format = excluded.format, name = excluded.name').run(
		sig,
		JSON.stringify({ head: f.head, map: f.map }),
		typeof b.name === 'string' ? b.name.slice(0, 80) : null
	);
}

// —— the preview ——

interface Ctx {
	imp: { id: number; month: string };
	period: ReturnType<typeof getPeriod>;
	th: Thresholds;
	cards: Map<string, { accountId: number; personId: number; name: string }>;
	rules: Rule<number>[];
	notes: Map<number, string | null>;
	hints: Map<string, number>;
	cats: Set<number>;
	/** the latest sum of a merchant on a card in the months before */
	history: Map<string, { month: string; amount: number }>;
	/** fingerprints written by other imports */
	known: Set<string>;
	expected: { id: number; month: string; key: string; partN: number }[];
	/** the payments of deals in parts written by hand, waited for: a statement's payment is known by them loosely */
	manual: { id: number; month: string; key: string; personId: number; partOf: number; partN: number; amount: number }[];
}

function context(db: Database.Database, imp: { id: number; month: string }): Ctx {
	const cats = new Set((db.prepare('select id from categories where is_group = 0 and archived_at is null').all() as { id: number }[]).map((c) => c.id));
	const ruleRows = db.prepare('select id, key, card, category_id as categoryId, ask, note from merchant_rules').all() as { id: number; key: string; card: string | null; categoryId: number | null; ask: number; note: string | null }[];
	const hints = new Map<string, number>();
	for (const h of db.prepare('select word, category_id as categoryId from issuer_hints order by hits desc').all() as { word: string; categoryId: number }[])
		if (!hints.has(h.word) && cats.has(h.categoryId)) hints.set(h.word, h.categoryId);
	const history = new Map<string, { month: string; amount: number }>();
	for (const h of db
		.prepare(`select r.card, r.key, i.month, r.amount, r.currency, r.rate from import_rows r join imports i on i.id = r.import_id
			where r.expense_id is not null and i.month < ? order by i.month`)
		.all(imp.month) as { card: string | null; key: string; month: string; amount: number; currency: string; rate: number | null }[])
		history.set(repeatKey(h.card, h.key), { month: h.month, amount: shekels(h) ?? 0 });
	return {
		imp,
		period: getPeriod(db),
		th: getThresholds(db),
		cards: new Map(
			(db.prepare(`select id, person_id as personId, name, last4 from accounts where last4 is not null and archived_at is null`).all() as { id: number; personId: number; name: string; last4: string }[]).map(
				(a) => [a.last4, { accountId: a.id, personId: a.personId, name: a.name }]
			)
		),
		rules: ruleRows.map((r) => ({ id: r.id, key: r.key, card: r.card, value: r.categoryId !== null && cats.has(r.categoryId) ? r.categoryId : null, ask: !!r.ask })),
		notes: new Map(ruleRows.map((r) => [r.id, r.note])),
		hints,
		cats,
		history,
		known: new Set((db.prepare('select fingerprint from import_rows where import_id != ? and expense_id is not null').all(imp.id) as { fingerprint: string }[]).map((r) => r.fingerprint)),
		expected: (db.prepare(`select id, month, card, key, part_total as partTotal, part_of as partOf, part_n as partN from expected_payments where status = 'open'`).all() as {
			id: number;
			month: string;
			card: string | null;
			key: string;
			partTotal: number | null;
			partOf: number;
			partN: number;
		}[]).map((e) => ({ id: e.id, month: e.month, key: partKey(e.card, e.key, e.partTotal, e.partOf), partN: e.partN })),
		manual: db
			.prepare(`select id, month, key, person_id as personId, part_of as partOf, part_n as partN, amount from expected_payments where status = 'open' and key like 'manual:%'`)
			.all() as Ctx['manual']
	};
}

/** The payments still to come of a deal paid in parts, from the month after this one */
function futuresOf(r: ImportRow, month: string, amount: number, expected: Ctx['expected'], manual: Ctx['manual'] = [], adopt: string | null = null): Future[] {
	if (!r.partN || !r.partOf || r.partN >= r.partOf) return [];
	const key = partKey(r.card, r.key, r.partTotal, r.partOf);
	const out: Future[] = [];
	for (let n = r.partN + 1, m = addMonths(month, 1); n <= r.partOf; n++, m = addMonths(m, 1)) {
		if (expected.some((e) => e.key === key && e.partN === n)) continue;
		// a deal written by hand already waits for its payments: they are not put in twice
		if (adopt && manual.some((e) => e.key === adopt && e.partN === n)) continue;
		let a = amount;
		// the last payment takes what is left of the deal: a few agorot of rounding
		if (n === r.partOf && r.partTotal !== null && r.currency === 'ILS') {
			const rest = r.partTotal - r.amount * (r.partOf - 1);
			if (rest > 0 && Math.abs(rest - r.amount) <= Math.max(100, r.amount * 0.05)) a = rest;
		}
		out.push({ month: m, n, amount: a });
	}
	return out;
}

function rowOf(db: Database.Database, c: Ctx, r: ImportRow, all: ImportRow[]): Row {
	const card = r.card ? c.cards.get(r.card) : undefined;
	// the spec, «Месяц операции»: the card's bill charged on the day a month starts closes the month before it —
	// with the month starting on the 10th, a charge of 10.12 is November's
	const suggested = budgetMonth(dayOf(r.charged ? shiftDay(r.charged, -1) : r.date), c.period);
	const month = r.month ?? suggested;
	const amount = shekels(r);
	const m = matchRule(c.rules, r.key, r.card, c.th.prefix);
	const rule = m.kind === 'rule' || m.kind === 'ask' ? m.rule : m.kind === 'none' ? m.rule : null;
	// a written line stands where its record stands now: moved in the journal or here, it shows the move
	const own = r.expenseCat !== null && c.cats.has(r.expenseCat) ? r.expenseCat : r.categoryId !== null && c.cats.has(r.categoryId) ? r.categoryId : null;
	const categoryId = own ?? (m.kind === 'rule' ? m.rule.value : null);
	const how: Row['how'] = own !== null ? 'own' : m.kind === 'rule' ? m.how : null;
	const hint = m.kind === 'ask' ? m.rule.value : r.branch ? (c.hints.get(r.branch) ?? null) : null;
	const pKey = r.partOf ? partKey(r.card, r.key, r.partTotal, r.partOf) : null;
	const exp = pKey ? c.expected.filter((e) => e.key === pKey && e.month === month) : [];
	let expected = exp.find((e) => e.partN === r.partN)?.id ?? null;
	// a deal in parts written by hand (6.12.2026): its payment is the same person's, of the month, «n of N», about the same sum
	let adopt: string | null = null;
	if (pKey && expected === null && !exp.length && card && amount !== null) {
		const m = c.manual.find((e) => e.personId === card.personId && e.month === month && e.partOf === r.partOf && e.partN === r.partN && Math.abs(e.amount - amount) <= Math.max(100, Math.round(e.amount * 0.05)));
		if (m) ((expected = m.id), (adopt = m.key));
	}
	const prev = c.history.get(repeatKey(r.card, r.key));
	// a monthly payment: a standing order, or the merchant on the card the month before (a deal in parts is expected, not repeated)
	const isRepeat = !r.partOf && (r.kind === 'standing' || (!!prev && prev.month === addMonths(c.imp.month, -1)));
	const repeat = isRepeat && amount !== null ? { prev: prev?.amount ?? null, changed: !!prev?.amount && Math.abs(amount - prev.amount) > (Math.abs(prev.amount) * c.th.repeatPct) / 100 } : null;

	let conflict: Conflict | null = null;
	if (r.decision !== 'take' && r.expenseId === null) {
		if (amount === null) conflict = { kind: 'rate' };
		else if (m.kind === 'conflict' && own === null) conflict = { kind: 'rules', categories: [...new Set(m.rules.map((x) => x.value!))] };
		else if (r.kind === 'standing' && all.filter((x) => x.card === r.card && x.key === r.key && x.kind === 'standing' && x.decision !== 'skip').length > 1) conflict = { kind: 'twice' };
		else if (exp.length && expected === null && !exp.some((e) => e.partN === r.partN)) conflict = { kind: 'part', expected: exp[0].partN };
		else if (card && !adopt) {
			const tol = Math.max(1, Math.round((Math.abs(amount) * c.th.dupPct) / 100));
			// a deal in parts keeps the day of its purchase in every statement: its other payments are not doubles
			const dup = db
				.prepare(`select e.id, e.month, e.date, e.amount, e.note, e.category_id as categoryId from expenses e left join import_rows ir on ir.expense_id = e.id
					where e.person_id = ? and e.date between ? and ? and abs(e.amount - ?) <= ? and (e.import_id is null or e.import_id != ?)
					and (ir.id is null or ? is null or not (ir.key = ? and ir.part_of = ? and ir.part_n != ?)) order by abs(e.amount - ?) limit 1`)
				.get(card.personId, shiftDay(r.date, -c.th.dupDays), shiftDay(r.date, c.th.dupDays), amount, tol, c.imp.id, r.partOf, r.key, r.partOf, r.partN, amount) as
				| { id: number; month: string; date: string; amount: number; note: string | null; categoryId: number }
				| undefined;
			if (dup && !c.known.has(r.fingerprint)) conflict = { kind: 'dup', expense: dup };
		}
	}
	let where: Part;
	if (r.expenseId !== null) where = 'written';
	else if (r.amount === 0) where = 'zero';
	else if (c.known.has(r.fingerprint)) where = 'known';
	else if (r.decision === 'skip') where = 'skipped';
	else if (!card) where = 'card';
	else if (conflict) where = 'conflict';
	else if (month !== c.imp.month && r.decision !== 'take') where = 'other';
	else if (categoryId === null || (m.kind === 'ask' && own === null)) where = 'decide';
	else where = repeat ? 'repeat' : 'month';
	const futures = categoryId !== null && amount !== null && where !== 'skipped' && where !== 'known' ? futuresOf(r, month, amount, c.expected, c.manual, adopt) : [];
	return {
		id: r.id,
		file: r.file,
		card: r.card,
		date: r.date,
		charged: r.charged,
		merchant: r.merchant,
		key: r.key,
		note: r.note,
		amount,
		orig: r.currency === 'ILS' ? null : { amount: r.amount, currency: r.currency, rate: r.rate },
		kind: r.kind,
		part: r.partN && r.partOf ? { n: r.partN, of: r.partOf, total: r.partTotal } : null,
		branch: r.branch,
		personId: card?.personId ?? null,
		accountId: card?.accountId ?? null,
		month,
		suggested,
		categoryId,
		how,
		ruleId: rule?.id ?? null,
		ruleNote: rule ? (c.notes.get(rule.id) ?? null) : null,
		ask: m.kind === 'ask',
		hint,
		conflict,
		repeat,
		expected,
		adopt,
		futures,
		futuresOn: !!r.futures,
		decision: r.decision,
		where,
		expenseId: r.expenseId
	};
}

const rowsOf = (db: Database.Database, importId: number) => db.prepare(`${ROW} where import_id = ? order by file, sheet, row`).all(importId) as ImportRow[];

/** The month's statements as the screen shows them */
export function preview(db: Database.Database, month: unknown): Preview {
	if (!isMonth(month)) throw new InputError('month must be YYYY-MM');
	const period = getPeriod(db);
	const base: Preview = { month, period: periodOf(month, period), closed: !!monthState(db, month).closedAt, importId: null, writtenAt: null, files: [], cards: [], rows: [], counts: {}, ready: { n: 0, sum: 0 } };
	const imp = importOf(db, month);
	if (!imp) return base;
	const c = context(db, { id: imp.id, month });
	const raw = rowsOf(db, imp.id);
	const rows = raw.map((r) => rowOf(db, c, r, raw));
	const files = JSON.parse(imp.files) as FileInfo[];
	const cards: CardSum[] = [];
	for (const card of [...new Set(rows.map((r) => r.card))]) {
		const mine = rows.filter((r) => r.card === card);
		const known = card ? c.cards.get(card) : undefined;
		const sheets = files.flatMap((f) => f.sheets).filter((s) => s.card === card);
		const total = sheets.every((s) => s.total === null) ? null : sheets.reduce((n, s) => n + (s.totalCurrency === 'ILS' || s.totalCurrency === null ? (s.total ?? 0) : mine.filter((r) => r.orig?.currency === s.totalCurrency).reduce((k, r) => k + (r.amount ?? 0), 0)), 0);
		const line = known ? (db.prepare(`select sum(amount) as s from lines where month = ? and section = 'cards' and account_id = ?`).get(month, known.accountId) as { s: number | null }).s : null;
		cards.push({ card, accountId: known?.accountId ?? null, personId: known?.personId ?? null, name: known?.name ?? null, n: mine.length, sum: mine.reduce((n, r) => n + (r.amount ?? 0), 0), total, line });
	}
	const counts: Preview['counts'] = {};
	for (const r of rows) counts[r.where] = (counts[r.where] ?? 0) + 1;
	const ready = rows.filter((r) => r.where === 'month' || r.where === 'repeat');
	return { ...base, importId: imp.id, writtenAt: imp.writtenAt, files, cards, rows, counts, ready: { n: ready.length, sum: ready.reduce((n, r) => n + (r.amount ?? 0), 0) } };
}

// —— the owner's answers ——

const importId = (db: Database.Database, month: unknown) => {
	if (!isMonth(month)) throw new InputError('month must be YYYY-MM');
	const imp = importOf(db, month);
	if (!imp) throw new InputError('В этом месяце выписок нет');
	return imp.id;
};

/**
 * Whose a card is, asked once: an account of the family takes its last four digits, or a new card is made for a
 * person. Kept for good.
 */
export function setCard(db: Database.Database, b: Record<string, unknown>) {
	const card = typeof b.card === 'string' && /^\d{4}$/.test(b.card) ? b.card : null;
	if (!card) throw new InputError('Номер карты — последние 4 цифры');
	db.transaction(() => {
		db.prepare('update accounts set last4 = null where last4 = ?').run(card);
		if (Number.isInteger(b.accountId)) {
			if (!db.prepare('select 1 from accounts where id = ?').get(b.accountId)) throw new InputError('Нет такого счёта');
			db.prepare('update accounts set last4 = ? where id = ?').run(card, b.accountId);
			return;
		}
		const name = String(b.name ?? '').trim().slice(0, 60);
		if (!name) throw new InputError('Как назвать карту?');
		if (!Number.isInteger(b.personId) || !db.prepare('select 1 from people where id = ?').get(b.personId)) throw new InputError('Чья это карта?');
		const order = (db.prepare('select coalesce(max(sort_order), 0) + 1 as n from accounts').get() as { n: number }).n;
		db.prepare(`insert into accounts (person_id, kind, name, joint, last4, sort_order) values (?, 'card', ?, ?, ?, ?)`).run(b.personId, name, b.joint ? 1 : 0, card, order);
	})();
}

/**
 * The answer about a merchant (the part «Нужно решить»): its category for all its lines here; «always» — as a rule
 * for every month to come; «ask» — it is two-sided and is asked every time (the answer is kept as a hint); a note —
 * the owner's words about it, shown whenever it comes. `keepRows` — the lines stay as they are (one line was answered
 * alone, only the merchant's note or «ask» changes).
 */
export function decide(db: Database.Database, month: unknown, b: Record<string, unknown>) {
	const id = importId(db, month);
	const key = typeof b.key === 'string' ? b.key : '';
	if (!key) throw new InputError('Какой магазин?');
	const cat = b.categoryId === null || b.categoryId === undefined ? null : Number(b.categoryId);
	if (cat !== null && !db.prepare('select 1 from categories where id = ? and is_group = 0').get(cat)) throw new InputError('Выберите категорию');
	const always = b.always === true;
	const ask = b.ask === true;
	const note = typeof b.note === 'string' ? b.note.trim().slice(0, 300) || null : undefined;
	const card = typeof b.card === 'string' && /^\d{4}$/.test(b.card) ? b.card : null;
	const sample = (db.prepare('select merchant from import_rows where import_id = ? and key = ? limit 1').get(id, key) as { merchant: string } | undefined)?.merchant ?? null;
	db.transaction(() => {
		const rule = db.prepare('select id from merchant_rules where key = ? and card is ?').get(key, card) as { id: number } | undefined;
		if (always || ask || note !== undefined || rule) {
			if (rule) {
				const sets = ['ask = ?'];
				const args: unknown[] = [ask ? 1 : 0];
				if (always || ask) sets.push('category_id = ?'), args.push(cat);
				if (note !== undefined) sets.push('note = ?'), args.push(note);
				db.prepare(`update merchant_rules set ${sets.join(', ')} where id = ?`).run(...args, rule.id);
			} else
				db.prepare('insert into merchant_rules (key, card, category_id, ask, note, sample, import_id) values (?, ?, ?, ?, ?, ?, ?)').run(key, card, always || ask ? cat : null, ask ? 1 : 0, note ?? null, sample, id);
		}
		// the lines take the answer: their own when it is for this time, the rule's when it is for always — unless the
		// answer was one line's alone and only the merchant's note or «ask» changed (`keepRows`)
		if (b.keepRows !== true)
			db.prepare(`update import_rows set category_id = ? where import_id = ? and key = ? and expense_id is null ${card ? 'and card = ?' : ''}`).run(always && !ask ? null : cat, id, key, ...(card ? [card] : []));
	})();
}

/**
 * Several merchants answered at once (the owner: «выбор по одному очень муторный»): one category for all of them —
 * each gets its rule, as «Всегда» would; a merchant asked about every time takes it for these lines only. Or all
 * their lines skipped.
 */
export function decideMany(db: Database.Database, month: unknown, b: Record<string, unknown>) {
	const items = (Array.isArray(b.items) ? b.items : []) as { key?: unknown; ids?: unknown; ask?: unknown }[];
	if (!items.length) throw new InputError('Ничего не выбрано');
	const skip = b.skip === true;
	if (!skip && (b.categoryId === null || b.categoryId === undefined)) throw new InputError('Выберите категорию');
	db.transaction(() => {
		for (const it of items) {
			const ids = Array.isArray(it.ids) ? it.ids.map(Number) : [];
			if (skip) for (const id of ids) setRow(db, month, { id, decision: 'skip' });
			else if (it.ask === true) for (const id of ids) setRow(db, month, { id, categoryId: b.categoryId });
			else decide(db, month, { key: it.key, categoryId: b.categoryId, always: true, ask: false });
		}
	})();
}

/** One line: its category (an exception — the rule stays), take or skip, the month it goes to, its next payments, a rate */
export function setRow(db: Database.Database, month: unknown, b: Record<string, unknown>) {
	const id = importId(db, month);
	const r = db.prepare(`${ROW} where id = ? and import_id = ?`).get(b.id, id) as ImportRow | undefined;
	if (!r) throw new InputError('Строка не найдена');
	if (r.expenseId !== null) throw new InputError('Строка уже записана: правьте её в журнале месяца');
	const sets: string[] = [];
	const args: unknown[] = [];
	if ('categoryId' in b) {
		if (b.categoryId !== null && !db.prepare('select 1 from categories where id = ? and is_group = 0').get(b.categoryId)) throw new InputError('Выберите категорию');
		sets.push('category_id = ?'), args.push(b.categoryId);
	}
	if ('decision' in b) {
		if (b.decision !== null && b.decision !== 'take' && b.decision !== 'skip') throw new InputError('take | skip');
		sets.push('decision = ?'), args.push(b.decision);
	}
	if ('month' in b) {
		if (b.month !== null && !isMonth(b.month)) throw new InputError('month must be YYYY-MM');
		sets.push('month = ?'), args.push(b.month);
	}
	if ('futures' in b) sets.push('futures = ?'), args.push(b.futures ? 1 : 0);
	if ('rate' in b) {
		const rate = Number(b.rate);
		if (!(rate > 0 && rate < 100)) throw new InputError('Курс — шекелей за единицу валюты');
		sets.push('rate = ?'), args.push(rate);
	}
	if (sets.length) db.prepare(`update import_rows set ${sets.join(', ')} where id = ?`).run(...args, r.id);
}

/**
 * A written line mapped again (the owner 6.12.2026: «что если я ошибся? что если хочу сделать другую привязку?»): its
 * record moves to the category; «always» — the merchant's rule changes too, and every line of it here follows: the
 * ones not written yet and the records already written. «ask» — the merchant is asked every time from now on; only
 * this record moves. The record's month must be open.
 */
export function remap(db: Database.Database, month: unknown, b: Record<string, unknown>): number {
	const id = importId(db, month);
	const r = db.prepare(`${ROW} where id = ? and import_id = ?`).get(b.id, id) as ImportRow | undefined;
	if (!r) throw new InputError('Строка не найдена');
	if (r.expenseId === null) throw new InputError('Строка ещё не записана');
	const cat = Number(b.categoryId);
	if (!db.prepare('select 1 from categories where id = ? and is_group = 0').get(cat)) throw new InputError('Выберите категорию');
	const always = b.always === true && b.ask !== true;
	let moved = 0;
	db.transaction(() => {
		if (always || b.ask === true || typeof b.note === 'string') decide(db, month, { key: r.key, categoryId: cat, always, ask: b.ask === true, note: b.note, keepRows: !always });
		const rows = always
			? (db.prepare('select id, expense_id as expenseId from import_rows where import_id = ? and key = ? and expense_id is not null').all(id, r.key) as { id: number; expenseId: number }[])
			: [{ id: r.id, expenseId: r.expenseId! }];
		for (const x of rows) {
			const cur = db.prepare('select category_id as c from expenses where id = ?').get(x.expenseId) as { c: number } | undefined;
			if (!cur) continue;
			if (cur.c !== cat) (saveExpense(db, { id: x.expenseId, categoryId: cat }), moved++);
			// the line keeps its own answer only when it is an exception to the rule
			db.prepare('update import_rows set category_id = ? where id = ?').run(always ? null : cat, x.id);
		}
	})();
	return moved;
}

/**
 * «Записать»: every line ready (its card, month and category known, nothing uncertain) becomes a record of its month's
 * journal; the categories' facts follow; the rules that answered count it; the issuer's words learn the categories;
 * an expected payment that came is closed and the next payments of a deal in parts are put into their months. What
 * is not ready stays in the preview for later.
 */
export function write(db: Database.Database, month: unknown): { written: number; sum: number } {
	const id = importId(db, month);
	const p = preview(db, month);
	const ready = p.rows.filter((r) => r.where === 'month' || r.where === 'repeat');
	for (const m of new Set(ready.map((r) => r.month))) assertOpen(db, m);
	const cells = new Set<string>();
	db.transaction(() => {
		const add = db.prepare(`insert into expenses (month, date, category_id, person_id, amount_expr, amount, note, cash, source, import_id, orig_amount, currency, rate)
			values (?, ?, ?, ?, ?, ?, ?, 0, 'statement', ?, ?, ?, ?)`);
		for (const r of ready) {
			const note = [r.merchant, r.note, r.part ? `${r.part.n}/${r.part.of}` : ''].filter(Boolean).join(' · ');
			const exp = Number(add.run(r.month, r.date, r.categoryId, r.personId, String(r.amount! / 100), r.amount, note.slice(0, 300), id, r.orig?.amount ?? null, r.orig?.currency ?? null, r.orig?.rate ?? null).lastInsertRowid);
			db.prepare('update import_rows set expense_id = ? where id = ?').run(exp, r.id);
			cells.add(`${r.categoryId}:${r.personId}:${r.month}`);
			if (r.ruleId !== null && r.how !== 'own') db.prepare('update merchant_rules set hits = hits + 1, last_seen = ? where id = ?').run(r.charged ?? r.date, r.ruleId);
			if (r.branch) db.prepare('insert into issuer_hints (word, category_id) values (?, ?) on conflict do update set hits = hits + 1').run(r.branch, r.categoryId);
			// a deal written by hand takes the statement's card and key: its next payments are known exactly
			if (r.adopt) db.prepare(`update expected_payments set card = ?, key = ?, merchant = ?, part_total = coalesce(?, part_total) where key = ?`).run(r.card, r.key, r.merchant, r.part?.total ?? null, r.adopt);
			if (r.expected !== null) db.prepare(`update expected_payments set status = 'paid', expense_id = ? where id = ?`).run(exp, r.expected);
			if (r.futuresOn)
				for (const f of r.futures)
					db.prepare(`insert into expected_payments (month, category_id, person_id, card, key, merchant, amount, part_n, part_of, part_total, import_id) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
						f.month, r.categoryId, r.personId, r.card, r.key, r.merchant, f.amount, f.n, r.part!.of, r.part!.total, id
					);
		}
		for (const cell of cells) {
			const [c, pid, m] = cell.split(':');
			refact(db, Number(c), Number(pid), m);
		}
		if (ready.length) db.prepare(`update imports set written_at = ${NOW} where id = ?`).run(id);
	})();
	return { written: ready.length, sum: ready.reduce((n, r) => n + (r.amount ?? 0), 0) };
}

/**
 * The import undone as a whole: its records leave their months (the facts follow), the payments it expected leave
 * the months to come, the payments it closed are expected again; the rules it taught go too, unless kept.
 */
export function undo(db: Database.Database, month: unknown, keepRules = true) {
	const id = importId(db, month);
	const spent = db.prepare('select id, month, category_id as categoryId, person_id as personId from expenses where import_id = ?').all(id) as { id: number; month: string; categoryId: number; personId: number }[];
	for (const m of new Set(spent.map((e) => e.month))) assertOpen(db, m);
	db.transaction(() => {
		const ids = spent.map((e) => e.id);
		if (ids.length) db.prepare(`update expected_payments set status = 'open', expense_id = null where expense_id in (${ids.map(() => '?').join(',')})`).run(...ids);
		db.prepare('delete from expenses where import_id = ?').run(id);
		for (const cell of new Set(spent.map((e) => `${e.categoryId}:${e.personId}:${e.month}`))) {
			const [c, pid, m] = cell.split(':');
			refact(db, Number(c), Number(pid), m);
		}
		db.prepare('delete from expected_payments where import_id = ?').run(id);
		if (!keepRules) db.prepare('delete from merchant_rules where import_id = ?').run(id);
		db.prepare('delete from import_rows where import_id = ?').run(id);
		db.prepare('delete from imports where id = ?').run(id);
	})();
}

/** Whether a month's import still has lines waiting for an answer */
export const waiting = (p: Preview) => OPEN_PARTS.reduce((n, k) => n + (p.counts[k] ?? 0), 0);

/** The screen's whole answer: the preview, and what its answers are chosen from — categories, people, the cards */
export function screen(db: Database.Database, month: unknown) {
	const p = preview(db, month);
	return {
		...p,
		categories: listCategories(db),
		people: listPeople(db),
		accounts: db.prepare(`select id, person_id as personId, name, joint, last4 from accounts where kind = 'card' and archived_at is null order by sort_order, id`).all() as {
			id: number;
			personId: number;
			name: string;
			joint: number;
			last4: string | null;
		}[],
		/** the payments of deals in installments this month waits for, and how they came */
		expected: db
			.prepare(`select id, merchant, amount, part_n as n, part_of as of, category_id as categoryId, person_id as personId, card, status from expected_payments where month = ? order by status = 'open' desc, merchant`)
			.all(p.month) as { id: number; merchant: string; amount: number; n: number; of: number; categoryId: number; personId: number; card: string | null; status: 'open' | 'paid' | 'closed' }[],
		/** the categories written to lately, the latest first */
		recent: (db.prepare('select category_id as id, max(id) as last from expenses group by category_id order by last desc limit 8').all() as { id: number }[]).map((r) => r.id)
	};
}
export type Screen = ReturnType<typeof screen>;

/**
 * What each card of the month's statements charges (the owner, 6.12.2026: «в тот момент когда я вставил реальные
 * карточки, мне нужно взять из них данные… и баланс более точный»): the statement's own total when it says one, else
 * the sum of its lines — for the cards whose account is known.
 */
export function cardBills(db: Database.Database, month: string): { accountId: number; personId: number; card: string; amount: number }[] {
	if (!isMonth(month) || !importOf(db, month)) return [];
	return preview(db, month)
		.cards.filter((c) => c.accountId !== null && c.personId !== null && c.card !== null)
		.map((c) => ({ accountId: c.accountId!, personId: c.personId!, card: c.card!, amount: billOf(c) }));
}

/**
 * Each card's bill and why the month's records of it differ (see `BillGap`): the simulator counts the cards as their
 * statements charge them, and shows the difference — what is not yet in the month's categories — line by line.
 */
export function billGaps(db: Database.Database, month: string): BillGap[] {
	if (!isMonth(month)) return [];
	const imp = importOf(db, month);
	if (!imp) return [];
	const p = preview(db, month);
	const exp = db.prepare('select month, amount from expenses where id = ?');
	const moved = db.prepare(
		`select e.amount, e.date, ir.merchant, i.month from expenses e join import_rows ir on ir.expense_id = e.id join imports i on i.id = ir.import_id
		 where e.month = ? and ir.card = ? and ir.import_id != ?`
	);
	const out: BillGap[] = [];
	for (const c of p.cards) {
		if (c.card === null || c.personId === null || c.accountId === null) continue;
		const lines: GapLine[] = [];
		const add = (why: GapLine['why'], amount: number, r: { date: string | null; merchant: string | null }, m?: string) => amount && lines.push({ why, amount, date: r.date, merchant: r.merchant, ...(m ? { month: m } : {}) });
		for (const r of p.rows) {
			if (r.card !== c.card || r.amount === null || r.where === 'zero') continue;
			if (r.where === 'written') {
				const e = exp.get(r.expenseId) as { month: string; amount: number } | undefined;
				if (!e) add('gone', r.amount, r);
				else if (e.month !== month) add('moved', r.amount, r, e.month);
				else if (e.amount !== r.amount) add('edited', r.amount - e.amount, r);
			} else if (r.where === 'skipped') add('skipped', r.amount, r);
			else if (r.where === 'known') add('known', r.amount, r);
			else if (r.where === 'other') add('other', r.amount, r, r.month);
			else add('open', r.amount, r);
		}
		if (c.total !== null && c.total !== c.sum) add('total', c.total - c.sum, { date: null, merchant: null });
		for (const e of moved.all(month, c.card, imp.id) as { amount: number; date: string; merchant: string; month: string }[]) add('in', -e.amount, e, e.month);
		out.push({ card: c.card, personId: c.personId, name: c.name, bill: billOf(c), lines: lines.sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount)) });
	}
	return out;
}

/**
 * The month's balance takes the cards' bills from the statements: a card's line gets the bill as its sum; a card
 * without a line gets one; a card with two lines or more is left alone (which of them — only the owner knows).
 * `accountId` — one card only. Answers how many lines changed.
 */
export function takeBills(db: Database.Database, month: string, accountId?: number): number {
	if (!isMonth(month)) throw new InputError('month must be YYYY-MM');
	let n = 0;
	db.transaction(() => {
		for (const b of cardBills(db, month)) {
			if (accountId !== undefined && b.accountId !== accountId) continue;
			const mine = db.prepare(`select id, amount from lines where month = ? and section = 'cards' and account_id = ?`).all(month, b.accountId) as { id: number; amount: number | null }[];
			const expr = (b.amount / 100).toFixed(2);
			if (mine.length > 1 || mine[0]?.amount === b.amount) continue;
			if (mine.length) editLine(db, mine[0].id, { expr });
			else {
				const name = (db.prepare('select name from accounts where id = ?').get(b.accountId) as { name: string }).name;
				const l = addLine(db, { month, personId: b.personId, section: 'cards', label: name, expr });
				db.prepare('update lines set account_id = ? where id = ?').run(b.accountId, l.id);
			}
			n++;
		}
	})();
	return n;
}
