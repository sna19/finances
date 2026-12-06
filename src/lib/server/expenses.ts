import type Database from 'better-sqlite3';
import { evalAmount, isMonth } from '../money.js';
import type { Expense } from '../month.js';
import { InputError } from './budget.js';
import { assertOpen } from './months.js';

/**
 * The month's journal on the server. A category's fact of a month (of a person) is what is typed into its cell
 * without a record plus its records here: the cell's `fact` always holds the whole, its `fact_expr` — the part
 * without records.
 */

const SEL = `select id, month, date, category_id as categoryId, person_id as personId, amount_expr as amountExpr, amount, note, cash, source from expenses`;
const row = (r: Omit<Expense, 'cash'> & { cash: number }): Expense => ({ ...r, cash: !!r.cash });

export const listExpenses = (db: Database.Database, month: string): Expense[] => (db.prepare(`${SEL} where month = ? order by date desc, id desc`).all(month) as (Omit<Expense, 'cash'> & { cash: number })[]).map(row);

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
	let id = old?.id ?? 0;
	db.transaction(() => {
		if (old) db.prepare('update expenses set date = ?, category_id = ?, person_id = ?, amount_expr = ?, amount = ?, note = ?, cash = ? where id = ?').run(date, cat.id, pid, text, amount, note, cash, old.id);
		else id = Number(db.prepare('insert into expenses (month, date, category_id, person_id, amount_expr, amount, note, cash) values (?, ?, ?, ?, ?, ?, ?, ?)').run(month, date, cat.id, pid, text, amount, note, cash).lastInsertRowid);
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
		db.prepare('delete from expenses where id = ?').run(old.id);
		refact(db, old.categoryId, old.personId, old.month);
	})();
}
