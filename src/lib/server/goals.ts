import type Database from 'better-sqlite3';
import { listDeals } from './expenses.js';
import { contribute, nextDue, type Goal } from '../goals.js';
import { budgetMonth, evalAmount, isMonth } from '../money.js';
import type { Installment } from '../frame.js';
import { getPeriod, InputError, listPeople } from './budget.js';
import { parseTags } from '../tags.js';
import { dropTags, listTags, setTags, tagsOf } from './tags.js';

/** Stage 4 on the server: the future expenses each person saves for. */

const GOAL = `select id, person_id as personId, name, kind, due, amount_expr as amountExpr, amount, saved_expr as savedExpr, saved,
	saved_month as savedMonth, paid_through as paidThrough, note, sort_order as sortOrder, done_at as doneAt, category_id as categoryId from goals`;
type Raw = Omit<Goal, 'done'> & { doneAt: string | null };
const goal = ({ doneAt, ...r }: Raw): Goal => ({ ...r, done: doneAt !== null });

export function listGoals(db: Database.Database, withDone = false) {
	const tags = tagsOf(db, 'goal');
	return (db.prepare(`${GOAL} ${withDone ? '' : 'where done_at is null'} order by sort_order, id`).all() as Raw[]).map((r) => ({ ...goal(r), tags: tags.get(r.id) ?? [] }));
}
export const getGoals = (db: Database.Database) => ({
	people: listPeople(db),
	goals: listGoals(db),
	categories: (db.prepare('select id, parent_id as parentId, is_group as isGroup, name, shared, every, anchor, sort_order as sortOrder, archived_at is not null as archived from categories where archived_at is null order by sort_order, id').all() as Record<string, unknown>[]).map((c) => ({ ...c, isGroup: !!c.isGroup, shared: !!c.shared, archived: false })),
	tags: listTags(db),
	/** the deals in parts: their payments still waited for, from this month on (6.12.2026) — the future already bound */
	installments: db
		.prepare(
			`select id, month, category_id as categoryId, person_id as personId, merchant, amount, part_n as n, part_of as of, status from expected_payments
			where month >= ? and status = 'open' order by month, merchant`
		)
		.all(budgetMonth(new Date(), getPeriod(db))) as Installment[],
	/** the deals themselves: what each still owes, paid so far, its end (6.12.2026) */
	deals: listDeals(db, budgetMonth(new Date(), getPeriod(db)))
});

function money(v: unknown, what: string, allowZero: boolean): { expr: string | null; value: number } {
	const text = v === null || v === undefined ? '' : String(v).trim().slice(0, 1000);
	const value = evalAmount(text);
	if (text && value === null) throw new InputError(`${what} — число или сумма чисел: 120+35.5`);
	if (!text && !allowZero) throw new InputError(`${what}: нужна сумма`);
	if ((value ?? 0) < 0 || (!allowZero && !value)) throw new InputError(`${what}: больше нуля`);
	return { expr: text || null, value: value ?? 0 };
}

/** A new goal, or a change of what is given */
export function saveGoal(db: Database.Database, b: Record<string, unknown>): number {
	const cur = b.id === undefined ? null : (db.prepare(`${GOAL} where id = ?`).get(b.id) as Raw | undefined);
	if (b.id !== undefined && !cur) throw new InputError('Расход не найден');
	const set: Record<string, unknown> = {};
	// «#слово» typed into the name becomes a tag; `tags` given as a list replaces them all
	let tags: string[] | null = Array.isArray(b.tags) ? (b.tags as string[]) : null;
	if (b.name !== undefined) {
		const typed = parseTags(String(b.name ?? ''));
		if (typed.tags.length) {
			b = { ...b, name: typed.name };
			tags = [...(tags ?? []), ...typed.tags];
		}
	}
	if (b.categoryId !== undefined) {
		if (b.categoryId !== null && (!Number.isInteger(b.categoryId) || !db.prepare('select 1 from categories where id = ?').get(b.categoryId))) throw new InputError('Такой категории нет');
		set.category_id = b.categoryId;
	}
	if (!cur || b.name !== undefined) {
		const name = String(b.name ?? '').trim();
		if (!name || name.length > 120) throw new InputError('Название — до 120 знаков');
		set.name = name;
	}
	if (!cur || b.personId !== undefined) {
		if (!Number.isInteger(b.personId) || !db.prepare('select 1 from people where id = ?').get(b.personId)) throw new InputError('Нет такого человека');
		set.person_id = b.personId;
	}
	const kind = (b.kind ?? cur?.kind) as string;
	if (!cur || b.kind !== undefined || b.due !== undefined) {
		if (kind !== 'yearly' && kind !== 'once' && kind !== 'someday') throw new InputError('Каждый год, один раз или без даты');
		// «без даты» has no month; one given a month again takes it from the request, not from what it had
		const due = kind === 'someday' ? '' : String(b.due ?? (cur?.kind === kind ? cur.due : ''));
		if (kind === 'yearly' ? !/^(0[1-9]|1[0-2])$/.test(due) : kind === 'once' ? !isMonth(due) : false) throw new InputError('Нужен месяц');
		set.kind = kind;
		set.due = due;
	}
	if (!cur || b.amountExpr !== undefined) {
		const a = money(b.amountExpr, 'Сумма', false);
		set.amount_expr = a.expr;
		set.amount = a.value;
	}
	if (b.savedExpr !== undefined) {
		const a = money(b.savedExpr, 'Отложено', true);
		set.saved_expr = a.expr;
		set.saved = a.value;
	}
	if (b.note !== undefined) set.note = typeof b.note === 'string' && b.note.trim() ? b.note.trim().slice(0, 1000) : null;
	if (!cur) {
		const n = (db.prepare('select coalesce(max(sort_order), 0) as n from goals').get() as { n: number }).n;
		const cols = { ...set, sort_order: n + 1 } as Record<string, unknown>;
		const keys = Object.keys(cols);
		const id = Number(db.prepare(`insert into goals (${keys.join(', ')}) values (${keys.map(() => '?').join(', ')})`).run(...keys.map((k) => cols[k])).lastInsertRowid);
		if (tags) setTags(db, 'goal', id, tags);
		return id;
	}
	const keys = Object.keys(set);
	if (keys.length) db.prepare(`update goals set ${keys.map((k) => `${k} = ?`).join(', ')} where id = ?`).run(...keys.map((k) => set[k]), cur.id);
	if (tags) setTags(db, 'goal', cur.id, tags);
	return cur.id;
}

/**
 * Paid: a one-off closes; a yearly one moves to the next year, and what was set aside goes down by its sum (what is
 * over stays for the next time).
 */
export function payGoal(db: Database.Database, id: unknown, now: string) {
	if (!isMonth(now)) throw new InputError('month must be YYYY-MM');
	const r = db.prepare(`${GOAL} where id = ?`).get(id) as Raw | undefined;
	if (!r) throw new InputError('Расход не найден');
	const g = goal(r);
	if (g.kind !== 'yearly') db.prepare(`update goals set done_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') where id = ?`).run(g.id);
	else db.prepare('update goals set paid_through = ?, saved = ?, saved_expr = null, saved_month = null where id = ?').run(nextDue(g, now), Math.max(0, g.saved - g.amount), g.id);
}

/**
 * The order of importance of the expenses without a date (5.12.2026): the list comes as dragged — the first is the
 * most wanted. Their places among all the expenses are kept, only dealt out anew.
 */
export function orderGoals(db: Database.Database, ids: unknown) {
	const list = Array.isArray(ids) ? [...new Set(ids.filter((x): x is number => Number.isInteger(x)))] : [];
	if (!list.length) return;
	const rows = db.prepare(`select id, sort_order as n from goals where id in (${list.map(() => '?').join(',')})`).all(...list) as { id: number; n: number }[];
	if (rows.length !== list.length) throw new InputError('Расход не найден');
	const places = rows.map((r) => r.n).sort((a, b) => a - b);
	for (let i = 1; i < places.length; i++) if (places[i] <= places[i - 1]) places[i] = places[i - 1] + 1;
	const put = db.prepare('update goals set sort_order = ? where id = ?');
	db.transaction(() => list.forEach((id, i) => put.run(places[i], id)))();
}

export function deleteGoal(db: Database.Database, id: unknown) {
	db.prepare('delete from goals where id = ?').run(id);
	if (Number.isInteger(id)) dropTags(db, 'goal', id as number);
}

/** The month's contribution is set aside — one tap for all the person's goals (or everyone's) */
export function contributeMonth(db: Database.Database, now: string, personId?: number): number {
	if (!isMonth(now)) throw new InputError('month must be YYYY-MM');
	const mine = listGoals(db).filter((g) => !personId || g.personId === personId);
	const set = db.prepare('update goals set saved = ?, saved_expr = null, saved_month = ? where id = ?');
	const list = contribute(mine, now);
	db.transaction(() => list.forEach((x) => set.run(x.saved, now, x.id)))();
	return list.length;
}
