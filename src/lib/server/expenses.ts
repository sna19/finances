import type Database from 'better-sqlite3';
import { addMonths, evalAmount, isMonth } from '../money.js';
import { dealsOf, splitPayments, type ExpectedRow } from '../installments.js';
import type { Expense, ExpensePart } from '../month.js';
import { InputError } from './budget.js';
import { assertOpen } from './months.js';

/**
 * The month's journal on the server. A category's fact of a month (of a person) is what is typed into its cell
 * without a record plus its records here: the cell's `fact` always holds the whole, its `fact_expr` — the part
 * without records.
 */

const SEL = `select id, month, date, category_id as categoryId, person_id as personId, amount_expr as amountExpr, amount, note, cash, source from expenses`;
const row = (r: Omit<Expense, 'cash'> & { cash: number }): Expense => ({ ...r, cash: !!r.cash });

/**
 * The month's records, the latest first; a statement's record knows its card — the last four digits and the account's
 * name (the owner: «фильтровать/группировать по кредиткам»)
 */
export const listExpenses = (db: Database.Database, month: string): Expense[] =>
	(
		db
			.prepare(
				`select e.id, e.month, e.date, e.category_id as categoryId, e.person_id as personId, e.amount_expr as amountExpr, e.amount, e.note, e.cash, e.source,
					ir.card as card, (select a.name from accounts a where a.last4 = ir.card order by a.archived_at is not null, a.id limit 1) as cardName
				from expenses e left join import_rows ir on ir.id = (select min(x.id) from import_rows x where x.expense_id = e.id)
				where e.month = ? order by e.date desc, e.id desc`
			)
			.all(month) as (Omit<Expense, 'cash'> & { cash: number; card: string | null; cardName: string | null })[]
	).map(({ card, cardName, ...r }) => {
		const parts = partsOf(db, r.id);
		return { ...row(r), ...(card ? { card, cardName } : {}), ...(parts.length ? { parts } : {}) };
	});

/** the parts of a record paid for someone else */
export const partsOf = (db: Database.Database, expenseId: number): ExpensePart[] =>
	(db.prepare('select for_person_id as forPersonId, other, amount, returned from expense_parts where expense_id = ? order by id').all(expenseId) as (Omit<ExpensePart, 'returned'> & { returned: number })[]).map((p) => ({ ...p, returned: !!p.returned }));

/**
 * The parts of a record as given: each for the other person of the two or for someone outside by name, a positive
 * sum; all together not more than the record. Checked against the record's sum as it is saved.
 */
function readParts(db: Database.Database, raw: unknown, payer: number, amount: number): ExpensePart[] {
	if (!Array.isArray(raw)) throw new InputError('Части платежа — списком');
	const parts = raw.map((x: Record<string, unknown>) => {
		const sum = Number(x?.amount);
		if (!Number.isInteger(sum) || sum <= 0) throw new InputError('Часть — сумма больше нуля');
		const other = typeof x.other === 'string' ? x.other.trim().slice(0, 60) : '';
		const pid = x.forPersonId === null || x.forPersonId === undefined ? null : Number(x.forPersonId);
		if (pid !== null) {
			if (pid === payer || !db.prepare('select 1 from people where id = ?').get(pid)) throw new InputError('Часть — за другого человека');
			return { forPersonId: pid, other: null, amount: sum, returned: x.returned === true };
		}
		if (!other) throw new InputError('За кого эта часть?');
		return { forPersonId: null, other, amount: sum, returned: x.returned === true };
	});
	if (parts.length && amount <= 0) throw new InputError('Возврат не делится на части');
	if (parts.reduce((n, p) => n + p.amount, 0) > amount) throw new InputError('Части больше, чем весь платёж');
	return parts;
}

/** Several records moved to one category at once (the journal's choice): each as if opened and saved */
export function moveExpenses(db: Database.Database, ids: unknown, categoryId: unknown) {
	const list = Array.isArray(ids) ? ids.map(Number).filter(Number.isInteger) : [];
	if (!list.length) throw new InputError('Ничего не выбрано');
	db.transaction(() => {
		for (const id of list) saveExpense(db, { id, categoryId });
	})();
}

/** The sum of a cell's records in the journal */
export const entriesSum = (db: Database.Database, categoryId: number, personId: number, month: string): number =>
	(db.prepare('select coalesce(sum(amount), 0) as s from expenses where category_id = ? and person_id = ? and month = ?').get(categoryId, personId, month) as { s: number }).s;

/** A cell's fact made whole again after its records changed: the part typed without a record plus the records */
export function refact(db: Database.Database, categoryId: number, personId: number, month: string) {
	const cur = db.prepare('select plan, fact_expr as factExpr, plan0 from category_months where category_id = ? and person_id = ? and month = ?').get(categoryId, personId, month) as { plan: number | null; factExpr: string | null; plan0: number | null } | undefined;
	const manual = evalAmount(cur?.factExpr ?? '');
	const { n, s } = db.prepare('select count(*) as n, coalesce(sum(amount), 0) as s from expenses where category_id = ? and person_id = ? and month = ?').get(categoryId, personId, month) as { n: number; s: number };
	const fact = manual === null && !n ? null : (manual ?? 0) + s;
	if (!cur) {
		if (fact !== null) db.prepare('insert into category_months (category_id, person_id, month, fact) values (?, ?, ?, ?)').run(categoryId, personId, month, fact);
	} else if (cur.plan === null && fact === null && cur.plan0 === null) db.prepare('delete from category_months where category_id = ? and person_id = ? and month = ?').run(categoryId, personId, month);
	else db.prepare(`update category_months set fact = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') where category_id = ? and person_id = ? and month = ?`).run(fact, categoryId, personId, month);
}

const isDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(v);

/** A record written (`id` — an existing one changed): the sum, its category, who paid, the day, a note, cash or not */
export function saveExpense(db: Database.Database, b: Record<string, unknown>): number {
	const old = b.id === undefined || b.id === null ? null : ((db.prepare(`${SEL} where id = ?`).get(b.id) as (Omit<Expense, 'cash'> & { cash: number }) | undefined) ?? null);
	if (b.id !== undefined && b.id !== null && !old) throw new InputError('Запись не найдена');
	const month = old?.month ?? b.month;
	if (!isMonth(month)) throw new InputError('month must be YYYY-MM');
	assertOpen(db, month);
	const cat = db.prepare('select id, is_group as isGroup from categories where id = ?').get(b.categoryId ?? old?.categoryId) as { id: number; isGroup: number } | undefined;
	if (!cat || cat.isGroup) throw new InputError('Выберите категорию расхода');
	const pid = (b.personId ?? old?.personId) as number;
	if (!Number.isInteger(pid) || !db.prepare('select 1 from people where id = ?').get(pid)) throw new InputError('Нет такого человека');
	const text = b.amountExpr === undefined ? (old?.amountExpr ?? String((old?.amount ?? 0) / 100)) : String(b.amountExpr ?? '').trim().slice(0, 200);
	const amount = evalAmount(text);
	if (amount === null || amount === 0) throw new InputError('Сумма — число или сумма чисел: 120+35.5');
	const date = b.date ?? old?.date;
	if (!isDate(date)) throw new InputError('Дата — день месяца');
	const note = b.note === undefined ? (old?.note ?? null) : String(b.note ?? '').trim().slice(0, 300) || null;
	const cash = b.cash === undefined ? (old?.cash ?? 0) : b.cash ? 1 : 0;
	// a purchase in parts written by hand (6.12.2026): the sum typed is the purchase's, this month gets its first payment
	const n = old || b.installments === undefined || b.installments === null ? 0 : Number(b.installments);
	if (n && (!Number.isInteger(n) || n < 2 || n > 60)) throw new InputError('Платежей — от 2 до 60');
	if (n && amount < 0) throw new InputError('Возврат не бывает в рассрочку');
	const pays = n ? splitPayments(amount, n) : [];
	const pay = n ? pays[0] : amount;
	const parts = b.parts === undefined ? null : readParts(db, b.parts, pid, pay);
	if (old && parts === null) {
		const had = partsOf(db, old.id);
		// the parts stay with the record: who they are for is checked again against its payer and sum
		if (had.length) readParts(db, had, pid, amount);
	}
	let id = old?.id ?? 0;
	db.transaction(() => {
		if (old) db.prepare('update expenses set date = ?, category_id = ?, person_id = ?, amount_expr = ?, amount = ?, note = ?, cash = ? where id = ?').run(date, cat.id, pid, text, amount, note, cash, old.id);
		else id = Number(db.prepare('insert into expenses (month, date, category_id, person_id, amount_expr, amount, note, cash) values (?, ?, ?, ?, ?, ?, ?, ?)').run(month, date, cat.id, pid, n ? String(pay / 100) : text, pay, n ? `${note ? `${note} · ` : ''}1/${n}` : note, cash).lastInsertRowid);
		if (n) {
			const what = note || (db.prepare('select name from categories where id = ?').get(cat.id) as { name: string }).name;
			const put = db.prepare(`insert into expected_payments (month, category_id, person_id, card, key, merchant, amount, part_n, part_of, part_total) values (?, ?, ?, null, ?, ?, ?, ?, ?, ?)`);
			pays.slice(1).forEach((a, i) => put.run(addMonths(month as string, i + 1), cat.id, pid, `manual:${id}`, what.slice(0, 120), a, i + 2, n, amount));
		}
		if (parts !== null) {
			db.prepare('delete from expense_parts where expense_id = ?').run(id);
			const put = db.prepare('insert into expense_parts (expense_id, for_person_id, other, amount, returned) values (?, ?, ?, ?, ?)');
			for (const p of parts) put.run(id, p.forPersonId, p.other, p.amount, p.returned ? 1 : 0);
		}
		if (old && (old.categoryId !== cat.id || old.personId !== pid)) refact(db, old.categoryId, old.personId, month);
		refact(db, cat.id, pid, month);
	})();
	return id;
}

export function deleteExpense(db: Database.Database, id: unknown) {
	const old = db.prepare(`${SEL} where id = ?`).get(id) as Expense | undefined;
	if (!old) return;
	assertOpen(db, old.month);
	db.transaction(() => {
		// a purchase in parts written by hand goes with its payments still waited for
		db.prepare(`delete from expected_payments where key = ? and status = 'open'`).run(`manual:${old.id}`);
		db.prepare('delete from expenses where id = ?').run(old.id);
		refact(db, old.categoryId, old.personId, old.month);
	})();
}

/** The deals in parts: every deal with a payment still waited for, and those ended in the last two months */
export function listDeals(db: Database.Database, now: string) {
	const rows = db
		.prepare(
			`select id, month, category_id as categoryId, person_id as personId, card, key, merchant, amount, part_n as n, part_of as "of", part_total as total, status
			from expected_payments where status in ('open', 'paid') order by part_n`
		)
		.all() as ExpectedRow[];
	return dealsOf(rows).filter((d) => d.next || d.last >= addMonths(now, -2));
}

/** A deal paid off early, or one that will not come: its payments are waited for no more */
export function closeDeal(db: Database.Database, ids: unknown) {
	if (!Array.isArray(ids) || !ids.every((x) => Number.isInteger(x))) throw new InputError('Платежи сделки — списком');
	const put = db.prepare(`update expected_payments set status = 'closed' where id = ? and status = 'open'`);
	db.transaction(() => ids.forEach((id) => put.run(id)))();
}
