import type Database from 'better-sqlite3';
import { personBalance } from '../balance.js';
import { monthsBetween, nextDue } from '../goals.js';
import { addMonths, evalAmount, isMonth } from '../money.js';
import type { PlanItem, Who } from '../plan.js';
import { parseTags } from '../tags.js';
import { InputError, listPeople, monthLines } from './budget.js';
import { listCategories } from './frame.js';
import { listGoals } from './goals.js';
import { dropTags, listTags, setTags, tagsOf } from './tags.js';

/** The month's planner on the server: the payments planned for a month, and what can be brought into it. */

const ITEM = `select id, month, name, amount_expr as amountExpr, amount, who, person_id as personId, share_expr as shareExpr, share, category_id as categoryId,
	day, done, repeat, every, goal_id as goalId, note, sort_order as sortOrder from plan_items`;
type Raw = Omit<PlanItem, 'done' | 'repeat' | 'tags'> & { done: number; repeat: number };
const item = (r: Raw, tags: number[] = []): PlanItem => ({ ...r, done: !!r.done, repeat: !!r.repeat, tags });
function monthItems(db: Database.Database, month: string) {
	const tags = tagsOf(db, 'plan');
	return (db.prepare(`${ITEM} where month = ? order by sort_order, id`).all(month) as Raw[]).map((r) => item(r, tags.get(r.id) ?? []));
}
const one = (db: Database.Database, id: number) => {
	const r = db.prepare(`${ITEM} where id = ?`).get(id) as Raw | undefined;
	if (!r) throw new InputError('Такого платежа нет');
	return item(r, tagsOf(db, 'plan').get(r.id) ?? []);
};

/**
 * A month's plan as the screen needs it: its payments; the future expenses due in this month that are not in it
 * yet; and the latest earlier month whose repeating payments this month has not taken.
 */
export function getPlan(db: Database.Database, month: string) {
	if (!isMonth(month)) throw new InputError('month must be YYYY-MM');
	const items = monthItems(db, month);
	const taken = new Set(items.map((i) => i.goalId).filter((x) => x !== null));
	const goals = listGoals(db)
		.filter((g) => !g.done && nextDue(g, month) === month && !taken.has(g.id))
		.map((g) => ({ goalId: g.id, name: g.name, amount: g.amount, personId: g.personId }));
	const people = listPeople(db);
	// each one's balance of the month, when the month's balance is kept: the plan is held against it
	const lines = monthLines(db, month);
	const balances = lines.length ? Object.fromEntries(people.map((p) => [p.id, personBalance(p.id, lines).balance])) : null;
	return { month, people, items, goals, repeat: repeating(db, month, items), categories: listCategories(db).filter((c) => !c.archived), tags: listTags(db), balances, groupOrder: groupOrder(db) };
}

/** The groups in the order they were dragged into: their keys (a group's name in lower case), the same in every month */
export function groupOrder(db: Database.Database): string[] {
	const r = db.prepare(`select value from settings where key = 'planGroupOrder'`).get() as { value: string } | undefined;
	try {
		const v = r ? JSON.parse(r.value) : [];
		return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
	} catch {
		return [];
	}
}
export function setGroupOrder(db: Database.Database, keys: unknown) {
	if (!Array.isArray(keys) || keys.some((k) => typeof k !== 'string') || keys.length > 500) throw new InputError('Порядок групп — список названий');
	db.prepare(`insert into settings (key, value) values ('planGroupOrder', ?) on conflict (key) do update set value = excluded.value`).run(JSON.stringify([...new Set(keys as string[])]));
}

/** The month's payments in the order given: the ids as they now stand, top to bottom */
export function orderItems(db: Database.Database, month: unknown, ids: unknown) {
	if (!isMonth(month)) throw new InputError('month must be YYYY-MM');
	if (!Array.isArray(ids) || ids.some((x) => !Number.isInteger(x))) throw new InputError('Порядок — список платежей');
	const set = db.prepare('update plan_items set sort_order = ? where id = ? and month = ?');
	db.transaction(() => (ids as number[]).forEach((id, i) => set.run(i + 1, id, month)))();
}

/**
 * The repeating payments this month can take: each by its latest appearance in the year before. A monthly one —
 * when it stood in the latest earlier month that has any; one paid once in N months — when this month is its N-th
 * (2.12.2026: «раз в два месяца, а то и в четыре, а то и в год»). What the month already has (by name) is left out.
 */
function repeating(db: Database.Database, month: string, items = monthItems(db, month)) {
	const prev = (db.prepare('select max(month) as m from plan_items where month < ? and repeat = 1').get(month) as { m: string | null }).m;
	if (!prev) return null;
	const key = (n: string) => n.trim().toLowerCase();
	const have = new Set(items.map((i) => key(i.name)));
	const tags = tagsOf(db, 'plan');
	const rows = (db.prepare(`${ITEM} where month < ? and month >= ? and repeat = 1 order by month desc, sort_order, id`).all(month, addMonths(month, -12)) as Raw[]).map((r) => item(r, tags.get(r.id) ?? []));
	const latest = new Map<string, PlanItem>();
	for (const r of rows) if (!latest.has(key(r.name))) latest.set(key(r.name), r);
	const list = [...latest.values()].filter((i) => !have.has(key(i.name)) && (i.every <= 1 ? i.month === prev : monthsBetween(i.month, month) % i.every === 0));
	return list.length ? { month: prev, items: list } : null;
}

function amountOf(text: unknown): { expr: string | null; amount: number | null } {
	const t = typeof text === 'string' ? text.trim() : typeof text === 'number' ? String(text) : '';
	if (!t) return { expr: null, amount: null };
	const amount = evalAmount(t);
	if (amount === null || amount < 0) throw new InputError('Сумма — число или сумма чисел: 330+300');
	return { expr: t, amount };
}
function whoOf(db: Database.Database, who: unknown, personId: unknown): { who: Who; personId: number | null } {
	if (who === 'none' || who === 'split') return { who, personId: null };
	if ((who !== 'person' && who !== 'parts') || !listPeople(db).some((p) => p.id === personId)) throw new InputError('Кто платит: пока никто, пополам, один из двоих или каждый свою часть');
	return { who, personId: personId as number };
}
function categoryOf(db: Database.Database, v: unknown): number | null {
	if (v === null || v === undefined || v === '') return null;
	if (!Number.isInteger(v) || !db.prepare('select 1 from categories where id = ?').get(v)) throw new InputError('Такой категории нет');
	return v as number;
}
const nameOf = (v: unknown) => (typeof v === 'string' ? v.trim().slice(0, 120) : '');
const nextOrder = (db: Database.Database, month: string) => (db.prepare('select coalesce(max(sort_order), 0) + 1 as n from plan_items where month = ?').get(month) as { n: number }).n;

const INSERT = `insert into plan_items (month, name, amount_expr, amount, who, person_id, share_expr, share, category_id, day, repeat, every, goal_id, note, sort_order)
	values (@month, @name, @expr, @amount, @who, @personId, @shareExpr, @share, @categoryId, @day, @repeat, @every, @goalId, @note, @sortOrder)`;

/**
 * A new expense: { month, name, expr, who?, personId?, categoryId?, goalId? }. It comes in not divided unless told
 * otherwise; «#слово» in its name becomes a tag. From a future expense it takes the name, the sum, the category,
 * the tags and the payer.
 */
export function addItem(db: Database.Database, b: Record<string, unknown>): PlanItem {
	if (!isMonth(b.month)) throw new InputError('month must be YYYY-MM');
	const month = b.month;
	const typed = parseTags(nameOf(b.name));
	let fields = { name: typed.name, ...amountOf(b.expr), ...whoOf(db, b.who ?? 'none', b.personId), categoryId: categoryOf(db, b.categoryId), goalId: null as number | null };
	let tags = typed.tags;
	if (b.goalId !== undefined && b.goalId !== null) {
		const g = listGoals(db).find((x) => x.id === b.goalId);
		if (!g) throw new InputError('Такого будущего расхода нет');
		if (monthItems(db, month).some((i) => i.goalId === g.id)) throw new InputError('Этот расход уже в плане месяца');
		fields = { name: g.name, expr: g.amountExpr ?? String(g.amount / 100), amount: g.amount, who: 'person', personId: g.personId, categoryId: g.categoryId ?? null, goalId: g.id };
		const all = listTags(db);
		tags = (g.tags ?? []).map((id) => all.find((t) => t.id === id)?.name).filter((x): x is string => !!x);
	}
	if (!fields.name && fields.amount === null) throw new InputError('Что оплатить — название или сумма');
	const id = Number(db.prepare(INSERT).run({ month, ...fields, shareExpr: null, share: null, day: null, repeat: 0, every: 1, note: null, sortOrder: nextOrder(db, month) }).lastInsertRowid);
	if (tags.length) setTags(db, 'plan', id, tags);
	return one(db, id);
}

/** A change: any of name, expr, who + personId, shareExpr, categoryId, tags, day, done, repeat, note */
export function editItem(db: Database.Database, id: number, b: Record<string, unknown>): PlanItem {
	const cur = one(db, id);
	const set: Record<string, unknown> = {};
	if (b.name !== undefined) {
		// a tag typed into the name is added to the ones it has
		const typed = parseTags(nameOf(b.name));
		set.name = typed.name;
		if (typed.tags.length) {
			const all = listTags(db);
			setTags(db, 'plan', id, [...cur.tags.map((t) => all.find((x) => x.id === t)?.name ?? ''), ...typed.tags].filter(Boolean));
		}
	}
	if (b.tags !== undefined) setTags(db, 'plan', id, b.tags);
	if (b.categoryId !== undefined) set.category_id = categoryOf(db, b.categoryId);
	if (b.shareExpr !== undefined) {
		const a = amountOf(b.shareExpr);
		set.share_expr = a.expr;
		set.share = a.amount;
	}
	if (b.expr !== undefined) {
		const a = amountOf(b.expr);
		set.amount_expr = a.expr;
		set.amount = a.amount;
	}
	if (b.who !== undefined) {
		const w = whoOf(db, b.who, b.personId ?? cur.personId);
		set.who = w.who;
		set.person_id = w.personId;
	}
	if (b.day !== undefined) {
		const d = b.day === null || b.day === '' ? null : Number(b.day);
		if (d !== null && !(Number.isInteger(d) && d >= 1 && d <= 31)) throw new InputError('День месяца — от 1 до 31');
		set.day = d;
	}
	if (b.done !== undefined) set.done = b.done ? 1 : 0;
	if (b.repeat !== undefined) set.repeat = b.repeat ? 1 : 0;
	if (b.every !== undefined) {
		if (![1, 2, 3, 4, 6, 12].includes(b.every as number)) throw new InputError('Повтор: каждый месяц или раз в 2, 3, 4, 6, 12 месяцев');
		set.every = b.every;
	}
	if (b.note !== undefined) set.note = typeof b.note === 'string' && b.note.trim() ? b.note.trim().slice(0, 500) : null;
	const cols = Object.keys(set);
	if (cols.length) db.prepare(`update plan_items set ${cols.map((c) => `${c} = ?`).join(', ')} where id = ?`).run(...cols.map((c) => set[c]), id);
	return one(db, id);
}

export function deleteItem(db: Database.Database, id: number) {
	one(db, id);
	db.prepare('delete from plan_items where id = ?').run(id);
	dropTags(db, 'plan', id);
}

/** The month takes the repeating payments of the latest earlier month it does not have yet: not paid, the same day */
export function takeRepeating(db: Database.Database, month: string): PlanItem[] {
	if (!isMonth(month)) throw new InputError('month must be YYYY-MM');
	const r = repeating(db, month);
	if (!r) return [];
	const add = db.prepare(INSERT);
	db.transaction(() => {
		let n = nextOrder(db, month);
		const all = listTags(db);
		for (const i of r.items) {
			const id = Number(add.run({ month, name: i.name, expr: i.amountExpr, amount: i.amount, who: i.who, personId: i.personId, shareExpr: i.shareExpr, share: i.share, categoryId: i.categoryId, day: i.day, repeat: 1, every: i.every, goalId: null, note: i.note, sortOrder: n++ }).lastInsertRowid);
			const names = i.tags.map((t) => all.find((x) => x.id === t)?.name).filter((x): x is string => !!x);
			if (names.length) setTags(db, 'plan', id, names);
		}
	})();
	return monthItems(db, month);
}
