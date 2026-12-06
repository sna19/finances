import type Database from 'better-sqlite3';
import { addMonths, isMonth, periodOf } from '../money.js';
import { CARRY_DEFAULT } from '../balance.js';
import { CLOSE_STEPS, type BankLine, type CardState, type CloseData, type Closing, type Expected, type Recurring } from '../closing.js';
import { editLine, getPeriod, InputError } from './budget.js';
import { refact } from './expenses.js';
import { assertOpen } from './months.js';
import { preview } from './statements.js';

/**
 * The month's closing on the server (6.12.2026, the spec «Закрытие месяца и выводы»): where it stands, the balance's
 * standing orders confirmed into the categories, what did not come and what is new, the answers kept with the month.
 */

const NOW = `strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`;

function dataOf(db: Database.Database, month: string): { step: number; data: CloseData } {
	const r = db.prepare('select close_step as step, close_data as data from month_states where month = ?').get(month) as { step: number; data: string | null } | undefined;
	let data: CloseData = {};
	try {
		data = r?.data ? JSON.parse(r.data) : {};
	} catch {
		/* a broken answer is no answer */
	}
	return { step: r?.step ?? 0, data };
}
function saveData(db: Database.Database, month: string, data: CloseData) {
	db.prepare('insert into month_states (month) values (?) on conflict (month) do nothing').run(month);
	db.prepare(`update month_states set close_data = ?, updated_at = ${NOW} where month = ?`).run(JSON.stringify(data), month);
}

/** the months a card's merchant was written in from the statements, with its latest sum: payments in parts left out */
function recurringHistory(db: Database.Database, upTo: string) {
	const rows = db
		.prepare(
			`select r.card, r.key, r.merchant, r.kind, e.month, e.amount, e.category_id as categoryId, e.person_id as personId
			from import_rows r join expenses e on e.id = r.expense_id
			where r.part_of is null and e.month <= ? and e.month >= ? order by e.month, e.date`
		)
		.all(upTo, addMonths(upTo, -3)) as { card: string | null; key: string; merchant: string; kind: string; month: string; amount: number; categoryId: number; personId: number }[];
	const by = new Map<string, { r: Recurring; months: Set<string>; standing: boolean }>();
	for (const x of rows) {
		const id = `${x.card ?? ''}|${x.key}`;
		const cur = by.get(id) ?? { r: { id, merchant: x.merchant, card: x.card, categoryId: x.categoryId, personId: x.personId, amount: x.amount, last: x.month }, months: new Set<string>(), standing: false };
		cur.months.add(x.month);
		cur.standing ||= x.kind === 'standing';
		cur.r = { ...cur.r, merchant: x.merchant, categoryId: x.categoryId, personId: x.personId, amount: x.amount, last: x.month };
		by.set(id, cur);
	}
	return by;
}
/** the months whose statements were written: only against them is an absence an absence */
const writtenMonths = (db: Database.Database) =>
	new Set((db.prepare('select distinct e.month from expenses e where e.source = ?').all('statement') as { month: string }[]).map((r) => r.month));

export function closing(db: Database.Database, month: unknown): Closing {
	if (!isMonth(month)) throw new InputError('month must be YYYY-MM');
	const { step, data } = dataOf(db, month);
	const p = preview(db, month);
	const waiting = (['card', 'conflict', 'decide', 'other'] as const).reduce((n, k) => n + (p.counts[k] ?? 0), 0) + p.ready.n;

	// the cards: the balance's card lines of the month, and every card the statements brought
	const balance = db
		.prepare(
			`select a.id as accountId, a.person_id as personId, a.name, a.last4, sum(l.amount) as line, count(l.amount) as typed
			from accounts a join lines l on l.account_id = a.id and l.section = 'cards' and l.month = ?
			where a.kind = 'card' group by a.id order by a.sort_order, a.id`
		)
		.all(month) as { accountId: number; personId: number; name: string; last4: string | null; line: number | null; typed: number }[];
	const cards: CardState[] = balance.map((b) => {
		const s = p.cards.find((c) => c.accountId === b.accountId);
		return { accountId: b.accountId, personId: b.personId, name: b.name, last4: b.last4, line: b.typed ? b.line : null, n: s?.n ?? 0, sum: s?.sum ?? 0, total: s?.total ?? null };
	});
	for (const c of p.cards)
		if (c.accountId !== null && !cards.some((x) => x.accountId === c.accountId))
			cards.push({ accountId: c.accountId, personId: c.personId!, name: c.name ?? '', last4: c.card, line: c.line, n: c.n, sum: c.sum, total: c.total });

	// the standing orders of the balance — the bank's, which no card statement shows
	const skipped = new Set(data.skipped ?? []);
	const bank: BankLine[] = (
		db
			.prepare(
				`select l.id, l.person_id as personId, l.label, l.amount, l.category_id as categoryId, l.no_link as noLink, e.id as expenseId, e.amount as expenseAmount
				from lines l left join expenses e on e.line_id = l.id
				where l.month = ? and l.section = 'standing' and l.transfer_to is null order by l.person_id, l.sort_order, l.id`
			)
			.all(month) as { id: number; personId: number; label: string; amount: number | null; categoryId: number | null; noLink: number; expenseId: number | null; expenseAmount: number | null }[]
	).map((l) => ({
		id: l.id,
		personId: l.personId,
		label: l.label,
		amount: l.amount,
		categoryId: l.categoryId,
		noLink: !!l.noLink,
		expense: l.expenseId !== null ? { id: l.expenseId, amount: l.expenseAmount! } : null,
		skipped: skipped.has(l.id)
	}));

	const expected = db
		.prepare(
			`select id, merchant, amount, part_n as n, part_of as of, category_id as categoryId, person_id as personId, card from expected_payments
			where month = ? and status = 'open' order by merchant`
		)
		.all(month) as Expected[];

	// monthly payments: gone for the second month — came two months running before; new — two months running, not before
	const m1 = addMonths(month, -1);
	const m2 = addMonths(month, -2);
	const m3 = addMonths(month, -3);
	const written = writtenMonths(db);
	const hist = recurringHistory(db, month);
	const missing: Recurring[] = [];
	const fresh: Recurring[] = [];
	if (written.has(month) && written.has(m1))
		for (const { r, months, standing } of hist.values()) {
			if (!months.has(month) && !months.has(m1) && months.has(m2) && months.has(m3)) missing.push(r);
			const isNew = months.has(month) && !months.has(m1) && standing;
			const twice = months.has(month) && months.has(m1) && !months.has(m2) && written.has(m2);
			if (isNew || twice) fresh.push(r);
		}

	const st = p.importId === null ? 'none' : p.writtenAt && !waiting ? 'written' : 'open';
	return { month, step, data, statements: st, waiting, cards, bank, expected, missing, fresh };
}

/** the step the closing stands at */
export function setStep(db: Database.Database, month: string, step: unknown) {
	if (!Number.isInteger(step) || (step as number) < 0 || (step as number) > CLOSE_STEPS.length) throw new InputError('Нет такого шага');
	db.prepare('insert into month_states (month) values (?) on conflict (month) do nothing').run(month);
	db.prepare(`update month_states set close_step = ?, updated_at = ${NOW} where month = ?`).run(step, month);
}

const lineOf = (db: Database.Database, month: string, id: unknown) => {
	const l = db.prepare(`select id, person_id as personId, label, amount, category_id as categoryId, section from lines where id = ? and month = ?`).get(id, month) as
		| { id: number; personId: number; label: string; amount: number | null; categoryId: number | null; section: string }
		| undefined;
	if (!l || l.section !== 'standing') throw new InputError('Строка не найдена');
	return l;
};

/**
 * A standing order linked to its category once: the months opened after it take the link along; the months already
 * opened get it too, where their same line has none.
 */
export function linkLine(db: Database.Database, month: string, b: Record<string, unknown>) {
	assertOpen(db, month);
	const l = lineOf(db, month, b.id);
	db.transaction(() => {
		editLine(db, l.id, b.noLink ? { noLink: true } : { categoryId: b.categoryId ?? null });
		db.prepare(
			`update lines set category_id = ?, no_link = ? where month > ? and person_id = ? and section = 'standing' and label = ? and category_id is null and no_link = 0`
		).run(b.noLink ? null : (b.categoryId ?? null), b.noLink ? 1 : 0, month, l.personId, l.label);
	})();
}

/** the record's day: the month's last day, or today if the month has not ended */
function dayOfRecord(db: Database.Database, month: string): string {
	const end = periodOf(month, getPeriod(db)).to;
	const today = new Date().toISOString().slice(0, 10);
	return today < end ? today : end;
}

/**
 * Standing orders confirmed: each becomes a record of its category with the mark «bank»; a sum typed here is the
 * balance's sum too. `ids` — the ones to confirm (all linked and not skipped when absent), `amounts` — typed sums.
 */
export function confirmLines(db: Database.Database, month: string, ids: unknown, amounts: unknown) {
	assertOpen(db, month);
	const c = closing(db, month);
	const want = Array.isArray(ids) ? new Set(ids) : null;
	const typed = (amounts && typeof amounts === 'object' ? amounts : {}) as Record<string, unknown>;
	const list = c.bank.filter((b) => (want ? want.has(b.id) : !b.skipped && !b.noLink && !b.expense) && b.categoryId !== null);
	const day = dayOfRecord(db, month);
	const cells = new Set<string>();
	db.transaction(() => {
		for (const b of list) {
			const t = typed[b.id];
			const amount = typeof t === 'number' && Number.isInteger(t) ? t : b.amount;
			if (amount === null) continue;
			if (amount !== b.amount) editLine(db, b.id, { expr: String(amount / 100) });
			if (b.expense) db.prepare(`update expenses set amount = ?, amount_expr = ?, category_id = ? where id = ?`).run(amount, String(amount / 100), b.categoryId, b.expense.id);
			else
				db.prepare(`insert into expenses (month, date, category_id, person_id, amount_expr, amount, note, cash, source, line_id) values (?, ?, ?, ?, ?, ?, ?, 0, 'bank', ?)`).run(
					month, day, b.categoryId, b.personId, String(amount / 100), amount, b.label.slice(0, 300) || null, b.id
				);
			cells.add(`${b.categoryId}:${b.personId}`);
		}
		if (list.length && c.data.skipped?.some((id) => list.some((b) => b.id === id))) saveData(db, month, { ...c.data, skipped: c.data.skipped.filter((id) => !list.some((b) => b.id === id)) });
		for (const cell of cells) {
			const [cat, pid] = cell.split(':').map(Number);
			refact(db, cat, pid, month);
		}
	})();
	return list.length;
}

/** A confirmed standing order taken back: its record goes, the fact follows */
export function unconfirmLine(db: Database.Database, month: string, id: unknown) {
	assertOpen(db, month);
	const l = lineOf(db, month, id);
	const e = db.prepare('select id, category_id as categoryId, person_id as personId from expenses where line_id = ?').get(l.id) as { id: number; categoryId: number; personId: number } | undefined;
	if (!e) return;
	db.transaction(() => {
		db.prepare('delete from expenses where id = ?').run(e.id);
		refact(db, e.categoryId, e.personId, month);
	})();
}

/** A standing order that did not go this month: nothing is written; the closing asks whether it has stopped */
export function skipLine(db: Database.Database, month: string, id: unknown, on: unknown) {
	assertOpen(db, month);
	const l = lineOf(db, month, id);
	if (on) unconfirmLine(db, month, l.id);
	const d = dataOf(db, month).data;
	const set = new Set(d.skipped ?? []);
	if (on) set.add(l.id);
	else set.delete(l.id);
	const missing = { ...d.missing };
	if (!on) delete missing[`line:${l.id}`];
	saveData(db, month, { ...d, skipped: [...set], missing });
}

/**
 * What did not come, answered. A payment in parts: wait — it and the deal's later payments move a month on; close —
 * they will not come. A monthly payment or a standing order: wait, or it has stopped (a standing order stopped is not
 * handed on to the next month). A new monthly payment: it is one, or not.
 */
export function answer(db: Database.Database, month: string, b: Record<string, unknown>) {
	assertOpen(db, month);
	const d = dataOf(db, month).data;
	if (b.kind === 'expected') {
		const e = db.prepare(`select id, card, key, part_of as partOf, part_n as partN, coalesce(part_total, -1) as total from expected_payments where id = ? and month = ? and status = 'open'`).get(b.id, month) as
			| { id: number; card: string | null; key: string; partOf: number; partN: number; total: number }
			| undefined;
		if (!e) throw new InputError('Платёж не найден');
		const deal = `coalesce(card, '') = coalesce(?, '') and key = ? and part_of = ? and coalesce(part_total, -1) = ? and status = 'open' and part_n >= ?`;
		if (b.value === 'wait') {
			const later = db.prepare(`select id, month from expected_payments where ${deal} order by part_n desc`).all(e.card, e.key, e.partOf, e.total, e.partN) as { id: number; month: string }[];
			db.transaction(() => later.forEach((x) => db.prepare('update expected_payments set month = ? where id = ?').run(addMonths(x.month, 1), x.id)))();
		} else if (b.value === 'close') db.prepare(`update expected_payments set status = 'closed' where ${deal}`).run(e.card, e.key, e.partOf, e.total, e.partN);
		else throw new InputError('wait | close');
		return;
	}
	if (b.kind === 'missing' || b.kind === 'line') {
		const key = b.kind === 'line' ? `line:${b.id}` : String(b.id ?? '');
		if (b.value !== 'wait' && b.value !== 'stopped' && b.value !== null) throw new InputError('wait | stopped');
		const missing = { ...d.missing };
		if (b.value === null) delete missing[key];
		else missing[key] = b.value;
		db.transaction(() => {
			if (b.kind === 'line') {
				const l = lineOf(db, month, b.id);
				// a standing order stopped is not handed on; one waited for goes on as before
				if (b.value === 'stopped') db.prepare(`update lines set carry = 'none' where id = ?`).run(l.id);
				else db.prepare(`update lines set carry = ? where id = ? and carry = 'none'`).run(CARRY_DEFAULT.standing, l.id);
			}
			saveData(db, month, { ...d, missing });
		})();
		return;
	}
	if (b.kind === 'fresh') {
		if (b.value !== 'yes' && b.value !== 'no' && b.value !== null) throw new InputError('yes | no');
		const fresh = { ...d.fresh };
		if (b.value === null) delete fresh[String(b.id)];
		else fresh[String(b.id)] = b.value;
		saveData(db, month, { ...d, fresh });
		return;
	}
	throw new InputError('unknown answer');
}
