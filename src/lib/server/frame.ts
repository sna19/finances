import type Database from 'better-sqlite3';
import { personBalance } from '../balance.js';
import { dueIn, EVERY, STARTER, type Category, type Cell, type Installment, type TagCell } from '../frame.js';
import { cleanTag } from '../tags.js';
import { evalAmount, isMonth } from '../money.js';
import { getPeriod, InputError, listPeople, monthLines } from './budget.js';
import { cleanRich } from '../rich.js';
import { spread, termApplies } from '../term.js';
import { goalsTotal, nextDue } from '../goals.js';
import { DEFAULT_SPLIT, isSplit, type Split } from '../shared.js';
import { listGoals } from './goals.js';
import { moveCellComments } from './comments.js';
import { dropTags, listTags, setTags, tagId, tagsOf } from './tags.js';
import { entriesSum, listExpenses } from './expenses.js';
import { monthReserves, monthState, prevNote } from './months.js';
import { listTemplates } from './templates.js';
import { isTemplate } from '../template.js';

/** Stage 2 on the server: the family's categories and each person's plan and fact in them by month. */

const CAT = `select id, parent_id as parentId, is_group as isGroup, name, shared, for_person_id as forPersonId, term_date as termDate, term_what as termWhat, term_note as termNote, term_after_expr as termAfterExpr, term_after as termAfter, every, anchor, sort_order as sortOrder, archived_at as archivedAt from categories`;
type Raw = Omit<Category, 'isGroup' | 'archived' | 'shared'> & { isGroup: number; shared: number; archivedAt: string | null };
const cat = ({ archivedAt, ...r }: Raw): Category => ({ ...r, isGroup: !!r.isGroup, shared: !!r.shared, archived: archivedAt !== null });

export const listCategories = (db: Database.Database) => (db.prepare(`${CAT} order by sort_order, id`).all() as Raw[]).map(cat);
/** the deals' payments expected from a month on (or in it alone): those that will not come left out */
export const installments = (db: Database.Database, month: string, onward = false): Installment[] =>
	db
		.prepare(
			`select id, month, category_id as categoryId, person_id as personId, merchant, amount, part_n as n, part_of as of, status from expected_payments
			where month ${onward ? '>=' : '='} ? and status in ('open', 'paid') order by month, merchant`
		)
		.all(month) as Installment[];

/**
 * A month's cells: the typed plan and fact of each person's category, and — in the plan — what the deals in parts
 * expect in it, apart from the typed part (`expected`); a category with only an expected payment gets a cell of it.
 */
export function monthCells(db: Database.Database, month: string): Cell[] {
	const cells = (db.prepare(`select category_id as categoryId, person_id as personId, plan_expr as planExpr, plan, fact_expr as factExpr, fact, paid, off, plan0 from category_months where month = ?`).all(month) as (Omit<Cell, 'paid' | 'off'> & { paid: number; off: number })[]).map(
		({ plan0, ...c }): Cell => ({ ...c, paid: !!c.paid, off: !!c.off, ...(plan0 != null ? { plan0 } : {}) })
	);
	for (const x of isTemplate(month) ? [] : installments(db, month)) {
		let c = cells.find((y) => y.categoryId === x.categoryId && y.personId === x.personId);
		if (!c) cells.push((c = { categoryId: x.categoryId, personId: x.personId, planExpr: null, plan: null, factExpr: null, fact: null, paid: false, off: false }));
		c.expected = (c.expected ?? 0) + x.amount;
		c.plan = (c.plan ?? 0) + x.amount;
		if (c.plan0 != null) c.plan0 += x.amount;
	}
	return cells;
}

/**
 * The month's frame as the screen needs it: categories, the month's numbers, and from the month's balance — each
 * person's income and what leaves their accounts, to hold the frame against.
 */
export function getFrame(db: Database.Database, month: string) {
	if (!isMonth(month)) throw new InputError('month must be YYYY-MM');
	const people = listPeople(db);
	const lines = monthLines(db, month);
	const goals = listGoals(db);
	const money = people.map((p) => {
		const b = personBalance(p.id, lines);
		// passed to the other person is theirs to spend and to sort, not a charge of this one's categories
		// what this month has to set aside for future expenses: a part of the frame the categories do not show
		const future = goalsTotal(goals.filter((g) => g.personId === p.id), month).now;
		// only the transfers made to settle the shared expenses count in the settlement — not a tax or a gift
		const settled = lines.filter((l) => l.personId === p.id && l.transferTo !== null && l.settles).reduce((s, l) => s + (l.amount ?? 0), 0);
		// already on the common account for the cards: what the simulator takes off this one's transfer
		const covers = lines.filter((l) => l.personId === p.id && l.covers && l.amount).map((l) => ({ label: l.label, amount: l.amount! }));
		return { personId: p.id, income: b.income, received: b.received, passed: b.passed, charged: b.spent - b.passed, settled, future, covers };
	});
	const source = (db.prepare('select max(month) as m from category_months where month < ? and cast(substr(month, 1, 4) as integer) >= 1000 and plan is not null').get(month) as { m: string | null }).m;
	const sourceNext = (db.prepare('select min(month) as m from category_months where month > ? and plan is not null').get(month) as { m: string | null }).m;
	// 3.12.2026, the planner folded into the categories: the tags on them, and the future expenses due this month
	const due = goals.filter((g) => !g.done && nextDue(g, month) === month).map((g) => ({ goalId: g.id, name: g.name, amount: g.amount, personId: g.personId, categoryId: g.categoryId ?? null }));
	return { month, people, categories: listCategories(db), cells: monthCells(db, month), money, source, sourceNext, planMonths: (db.prepare('select distinct month from category_months where plan is not null and month <> ? and cast(substr(month, 1, 4) as integer) >= 1000 order by month desc').all(month) as { month: string }[]).map((r) => r.month), split: getSplit(db), tags: listTags(db), catTags: Object.fromEntries(tagsOf(db, 'cat')), due, tagCells: monthTagCells(db, month), incomes: lines.filter((l) => l.section === 'income'), starts: lines.filter((l) => l.section === 'start'), reserves: isTemplate(month) ? [] : monthReserves(db, month), state: monthState(db, month), prevNote: isTemplate(month) ? null : prevNote(db, month), installments: isTemplate(month) ? [] : installments(db, month), expenses: listExpenses(db, month), templates: listTemplates(db) };
}

/** How the family's shared expenses are split between the two; in halves until they say otherwise */
export function getSplit(db: Database.Database): Split {
	const r = db.prepare(`select value from settings where key = 'split'`).get() as { value: string } | undefined;
	try {
		const v = r ? JSON.parse(r.value) : null;
		return isSplit(v) ? v : DEFAULT_SPLIT;
	} catch {
		return DEFAULT_SPLIT;
	}
}
export function setSplit(db: Database.Database, v: unknown) {
	if (!isSplit(v)) throw new InputError('Доля — пополам, по доходам или свой процент от 0 до 100');
	const clean: Split = v.mode === 'custom' ? { mode: 'custom', pct: Math.round(v.pct * 10) / 10 } : { mode: v.mode };
	db.prepare(`insert into settings (key, value) values ('split', ?) on conflict (key) do update set value = excluded.value`).run(JSON.stringify(clean));
}

function category(db: Database.Database, id: unknown): Category {
	const r = Number.isInteger(id) ? (db.prepare(`${CAT} where id = ?`).get(id) as Raw | undefined) : undefined;
	if (!r) throw new InputError('Категория не найдена');
	return cat(r);
}
function person(db: Database.Database, v: unknown): number {
	if (!Number.isInteger(v) || !db.prepare('select 1 from people where id = ?').get(v)) throw new InputError('Нет такого человека');
	return v as number;
}
const nameOf = (v: unknown) => {
	const s = String(v ?? '').trim();
	if (!s || s.length > 80) throw new InputError('Название — до 80 знаков');
	return s;
};

/** A person's typed plan or fact of a category in a month; an emptied one is removed, a row with neither goes */
export function setCell(db: Database.Database, b: Record<string, unknown>): Cell | null {
	if (!isMonth(b.month)) throw new InputError('month must be YYYY-MM');
	const c = category(db, b.categoryId);
	const pid = person(db, b.personId);
	if (c.isGroup) throw new InputError('Сумма ставится у категории, не у группы');
	const cur = db.prepare('select plan_expr as planExpr, plan, fact_expr as factExpr, fact, paid, off, plan0 from category_months where category_id = ? and person_id = ? and month = ?').get(c.id, pid, b.month) as (Omit<Cell, 'categoryId' | 'personId' | 'paid' | 'off'> & { paid: number; off: number }) | undefined;
	const next = { planExpr: cur?.planExpr ?? null, plan: cur?.plan ?? null, factExpr: cur?.factExpr ?? null, fact: cur?.fact ?? null, paid: cur?.paid ? 1 : 0, off: cur?.off ? 1 : 0 };
	if (b.off !== undefined) next.off = b.off ? 1 : 0;
	for (const k of ['plan', 'fact'] as const) {
		const typed = b[`${k}Expr`];
		if (typed === undefined) continue;
		const text = typed === null ? '' : String(typed).trim().slice(0, 2000);
		const value = evalAmount(text);
		if (text && value === null) throw new InputError('Сумма — число или сумма чисел: 120+35.5');
		next[`${k}Expr`] = text || null;
		next[k] = value;
		// a cell with records in the journal: what is typed into it is the whole fact — the records and the rest
		const entries = k === 'fact' ? entriesSum(db, c.id, pid, b.month) : 0;
		if (entries) {
			if (value !== null && value < entries) throw new InputError(`Меньше, чем уже записано в журнале месяца (${entries / 100}): исправьте записи журнала`);
			const rest = value === null ? 0 : value - entries;
			next.factExpr = rest ? String(rest / 100) : null;
			next.fact = value ?? entries;
		}
	}
	// the tick «paid»: what was planned is what was spent, unless a fact is already typed
	if (b.paid !== undefined) {
		next.paid = b.paid ? 1 : 0;
		if (b.paid && next.fact === null && next.plan !== null) {
			next.fact = next.plan;
			next.factExpr = next.planExpr;
		}
	}
	// an empty cell is gone — unless it remembers the plan that was approved
	const plan0 = (cur as { plan0?: number | null } | undefined)?.plan0 ?? null;
	if (next.plan === null && next.fact === null && plan0 === null) {
		db.prepare('delete from category_months where category_id = ? and person_id = ? and month = ?').run(c.id, pid, b.month);
		return null;
	}
	db.prepare(
		`insert into category_months (category_id, person_id, month, plan_expr, plan, fact_expr, fact, paid, off) values (@id, @pid, @month, @planExpr, @plan, @factExpr, @fact, @paid, @off)
		 on conflict (category_id, person_id, month) do update set plan_expr = @planExpr, plan = @plan, fact_expr = @factExpr, fact = @fact, paid = @paid, off = @off, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`
	).run({ id: c.id, pid, month: b.month, ...next });
	return { categoryId: c.id, personId: pid, ...next, paid: !!next.paid, off: !!next.off, ...(plan0 !== null ? { plan0 } : {}) };
}

/**
 * A month's frame into this one: plans only, and only where this month has none yet. The source is the month given
 * (any other month — an earlier or a later one: owner 3.12.2026, «выставил суммы в декабре; как применить их к
 * ноябрю?»), or the latest earlier month that has a plan. `replace` — the plans this month already has give way to
 * the source's («ноябрь не пуст, но я хочу всё же взять запланированные суммы»); what the source lacks is not touched.
 */
export function copyPlan(db: Database.Database, month: string, personId?: number, from?: unknown, replace = false): number {
	if (!isMonth(month)) throw new InputError('month must be YYYY-MM');
	const src = isMonth(from) && from !== month ? from : (db.prepare('select max(month) as m from category_months where month < ? and plan is not null').get(month) as { m: string | null }).m;
	if (!src) return 0;
	const rows = db
		.prepare(
			`select m.category_id as id, m.person_id as pid, m.plan_expr as planExpr, m.plan, m.off from category_months m join categories c on c.id = m.category_id
			  where m.month = ? and m.plan is not null and c.archived_at is null and c.every <= 1 ${personId ? 'and m.person_id = ?' : ''}`
		)
		.all(...(personId ? [src, personId] : [src])) as { id: number; pid: number; planExpr: string | null; plan: number; off?: number }[];
	const put = db.prepare(
		`insert into category_months (category_id, person_id, month, plan_expr, plan, off) values (?, ?, ?, ?, ?, ?)
		 on conflict (category_id, person_id, month) do update set plan_expr = excluded.plan_expr, plan = excluded.plan, off = excluded.off ${replace ? '' : 'where category_months.plan is null'}`
	);
	// what is paid once in several months: only in a month it falls in, from the last time each person planned it
	// from a later month there is no «last time» behind: what that month itself holds is taken
	const earlier = db.prepare(`select person_id as pid, plan_expr as planExpr, plan from category_months where category_id = ? and month ${src > month ? '= ?' : '< ?'} and plan is not null ${personId ? 'and person_id = ?' : ''} order by month desc`);
	for (const c of listCategories(db).filter((x) => !x.archived && !x.isGroup && x.every > 1 && (isTemplate(month) || dueIn(x, month)))) {
		const seen = new Set<number>();
		for (const r of earlier.all(...(personId ? [c.id, src > month ? src : month, personId] : [c.id, src > month ? src : month])) as { pid: number; planExpr: string | null; plan: number }[]) {
			if (seen.has(r.pid)) continue;
			seen.add(r.pid);
			rows.push({ id: c.id, ...r });
		}
	}
	// a term with a price after it: from the month its day falls in, the plan is the new price — in the shares it had
	const period = getPeriod(db);
	for (const c of listCategories(db).filter((x) => x.termAfter != null && termApplies(x.termDate, month, period))) {
		const mine = rows.filter((r) => r.id === c.id);
		if (!mine.length || mine.reduce((k, r) => k + r.plan, 0) === c.termAfter) continue;
		spread(c.termAfter!, mine.map((r) => r.plan)).forEach((v, k) => ((mine[k].plan = v), (mine[k].planExpr = String(v / 100))));
	}
	let n = 0;
	db.transaction(() => {
		// what was switched off stays switched off, with its sum, until it is switched on
		for (const r of rows) n += put.run(r.id, r.pid, month, r.planExpr, r.plan, r.off ? 1 : 0).changes;
	})();
	return n;
}

const nextOrder = (db: Database.Database) => (db.prepare('select coalesce(max(sort_order), 0) as n from categories').get() as { n: number }).n + 1;

/** A new category or group, or a change of one: its name, its group, its place among its neighbours, the archive */
export function saveCategory(db: Database.Database, b: Record<string, unknown>): number {
	if (b.id === undefined) {
		const isGroup = b.isGroup === true;
		let parentId: number | null = null;
		if (b.parentId !== null && b.parentId !== undefined) {
			const g = category(db, b.parentId);
			if (!g.isGroup || isGroup) throw new InputError('Категория кладётся в группу, группа — не в группу');
			parentId = g.id;
		}
		return Number(db.prepare('insert into categories (parent_id, is_group, name, sort_order) values (?, ?, ?, ?)').run(parentId, isGroup ? 1 : 0, nameOf(b.name), nextOrder(db)).lastInsertRowid);
	}
	const c = category(db, b.id);
	if (b.name !== undefined) db.prepare('update categories set name = ? where id = ?').run(nameOf(b.name), c.id);
	if (b.parentId !== undefined && !c.isGroup) {
		let parentId: number | null = null;
		if (b.parentId !== null) {
			const g = category(db, b.parentId);
			if (!g.isGroup) throw new InputError('Категория кладётся в группу');
			parentId = g.id;
		}
		db.prepare('update categories set parent_id = ?, sort_order = ? where id = ?').run(parentId, nextOrder(db), c.id);
	}
	if (b.move === 'up' || b.move === 'down') {
		// among its neighbours: the categories of its group, or the top level of the person
		const sibs = listCategories(db).filter((x) => x.parentId === c.parentId && !x.archived);
		const i = sibs.findIndex((x) => x.id === c.id);
		const j = b.move === 'up' ? i - 1 : i + 1;
		if (i >= 0 && j >= 0 && j < sibs.length) {
			[sibs[i], sibs[j]] = [sibs[j], sibs[i]];
			const orders = sibs.map((x) => x.sortOrder).sort((x, y) => x - y);
			const set = db.prepare('update categories set sort_order = ? where id = ?');
			db.transaction(() => sibs.forEach((x, k) => set.run(orders[k] === orders[k - 1] ? orders[k] + k : orders[k], x.id)))();
		}
	}
	if (b.shared !== undefined) db.prepare('update categories set shared = ?, for_person_id = case when ? then null else for_person_id end where id = ?').run(b.shared ? 1 : 0, b.shared ? 1 : 0, c.id);
	// a term: the day something about it ends, in a few words, with a note and the price after it; null takes it off
	if (b.term !== undefined) {
		const tm = b.term as Record<string, unknown> | null;
		if (!tm || !tm.date) db.prepare('update categories set term_date = null, term_what = null, term_note = null, term_after_expr = null, term_after = null where id = ?').run(c.id);
		else {
			if (c.isGroup) throw new InputError('Срок ставится у категории, не у группы');
			if (typeof tm.date !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(tm.date)) throw new InputError('Срок — день: год, месяц, число');
			const text = String(tm.afterExpr ?? '').trim().slice(0, 200);
			const after = evalAmount(text);
			if (text && after === null) throw new InputError('Цена после срока — число или сумма чисел');
			db.prepare('update categories set term_date = ?, term_what = ?, term_note = ?, term_after_expr = ?, term_after = ? where id = ?').run(tm.date, String(tm.what ?? '').trim().slice(0, 120) || null, cleanRich(tm.note), text || null, after, c.id);
		}
	}
	// whom it is for: the family, one of the people, or — nothing said — whoever pays
	if (b.forWhom !== undefined) {
		if (b.forWhom === 'family') db.prepare('update categories set shared = 1, for_person_id = null where id = ?').run(c.id);
		else if (b.forWhom === null || b.forWhom === 'payer') {
			// in a group that has an answer of its own «whoever pays» has to be said, or the group's answer would return
			const g = !c.isGroup && c.parentId !== null ? category(db, c.parentId) : null;
			db.prepare('update categories set shared = 0, for_person_id = ? where id = ?').run(g && (g.shared || g.forPersonId) ? 0 : null, c.id);
		}
		else db.prepare('update categories set shared = 0, for_person_id = ? where id = ?').run(person(db, b.forWhom), c.id);
	}
	if (b.tags !== undefined) setTags(db, 'cat', c.id, b.tags);
	if (b.every !== undefined) {
		if (c.isGroup || !(EVERY as readonly number[]).includes(b.every as number)) throw new InputError('Как часто: каждый месяц или раз в 2, 3, 4, 6, 12 месяцев');
		// counted from the month given (the one looked at), or from the one it already had
		const anchor = isMonth(b.anchor) ? b.anchor : c.anchor;
		if ((b.every as number) > 1 && !anchor) throw new InputError('Нужен месяц, в котором расход платится');
		db.prepare('update categories set every = ?, anchor = ? where id = ?').run(b.every, (b.every as number) > 1 ? anchor : null, c.id);
	} else if (b.anchor !== undefined && isMonth(b.anchor) && c.every > 1) db.prepare('update categories set anchor = ? where id = ?').run(b.anchor, c.id);
	if (b.archived !== undefined) {
		const at = b.archived ? new Date().toISOString() : null;
		// a group goes to the archive with what stands in it; numbers already entered stay in their months
		db.prepare('update categories set archived_at = ? where id = ? or parent_id = ?').run(at, c.id, c.isGroup ? c.id : -1);
	}
	return c.id;
}

export const monthTagCells = (db: Database.Database, month: string) =>
	db.prepare(`select category_id as categoryId, person_id as personId, tag_id as tagId, plan_expr as planExpr, plan, fact_expr as factExpr, fact from category_tag_months where month = ?`).all(month) as TagCell[];

/**
 * A part of a category's month under a tag (owner 3.12.2026: «для категории выбрать тег и написать для этого тега
 * сумму; категория расскажет, сколько в общем»): a person's plan or fact of the category that belongs to the tag,
 * typed as amounts are. The tag is given by its name and made when new; both sums emptied — the part is gone.
 */
export function setTagCell(db: Database.Database, b: Record<string, unknown>): TagCell | null {
	if (!isMonth(b.month)) throw new InputError('month must be YYYY-MM');
	const c = category(db, b.categoryId);
	const pid = person(db, b.personId);
	if (c.isGroup) throw new InputError('Разбивка по тегам — у категории, не у группы');
	const name = cleanTag(b.tag);
	if (!name) throw new InputError('Тег — одно слово до 30 знаков: буквы, цифры, «_», «-»');
	const tid = tagId(db, name);
	const cur = db.prepare('select plan_expr as planExpr, plan, fact_expr as factExpr, fact from category_tag_months where category_id = ? and person_id = ? and month = ? and tag_id = ?').get(c.id, pid, b.month, tid) as Omit<TagCell, 'categoryId' | 'personId' | 'tagId'> | undefined;
	const next = { planExpr: cur?.planExpr ?? null, plan: cur?.plan ?? null, factExpr: cur?.factExpr ?? null, fact: cur?.fact ?? null };
	for (const k of ['plan', 'fact'] as const) {
		const typed = b[`${k}Expr`];
		if (typed === undefined) continue;
		const text = typed === null ? '' : String(typed).trim().slice(0, 2000);
		const value = evalAmount(text);
		if (text && value === null) throw new InputError('Сумма — число или сумма чисел: 120+35.5');
		next[`${k}Expr`] = text || null;
		next[k] = value;
	}
	if (next.plan === null && next.fact === null) {
		db.prepare('delete from category_tag_months where category_id = ? and person_id = ? and month = ? and tag_id = ?').run(c.id, pid, b.month, tid);
		db.prepare('delete from tags where id not in (select tag_id from tag_links) and id not in (select tag_id from category_tag_months)').run();
		return null;
	}
	db.prepare(
		`insert into category_tag_months (category_id, person_id, month, tag_id, plan_expr, plan, fact_expr, fact) values (@cid, @pid, @month, @tid, @planExpr, @plan, @factExpr, @fact)
		 on conflict (category_id, person_id, month, tag_id) do update set plan_expr = @planExpr, plan = @plan, fact_expr = @factExpr, fact = @fact`
	).run({ cid: c.id, pid, month: b.month, tid, ...next });
	return { categoryId: c.id, personId: pid, tagId: tid, ...next };
}

/**
 * A category's plan of a month divided in halves between the people: what all of them planned together, in equal
 * parts (the odd agora to the first). The planner's «пополам», now a deed on a category.
 */
export function splitPlan(db: Database.Database, categoryId: unknown, month: unknown) {
	if (!isMonth(month)) throw new InputError('month must be YYYY-MM');
	const c = category(db, categoryId);
	const people = listPeople(db);
	const total = (db.prepare('select coalesce(sum(plan), 0) as s from category_months where category_id = ? and month = ?').get(c.id, month) as { s: number }).s;
	if (!total) throw new InputError('Делить нечего: у категории нет плана в этом месяце');
	const part = Math.trunc(total / people.length);
	people.forEach((p, i) => setCell(db, { month, categoryId: c.id, personId: p.id, planExpr: String((part + (i < total - part * people.length ? 1 : 0)) / 100) }));
}

/**
 * Several categories marked the family's, or the mark taken off, at once (owner 3.12.2026: «выбрать множество и
 * пометить или отменить сразу все выбранные»). Taken off a category whose group stays the family's, the mark would
 * come back from the group — so such a category is said to be whoever's pays it.
 */
export function markShared(db: Database.Database, ids: unknown, shared: unknown) {
	if (!Array.isArray(ids) || ids.some((x) => !Number.isInteger(x))) throw new InputError('Что отметить — список категорий');
	const picked = new Set(ids as number[]);
	const all = listCategories(db);
	const on = db.prepare('update categories set shared = 1, for_person_id = null where id = ?');
	const off = db.prepare('update categories set shared = 0 where id = ?');
	const own = db.prepare('update categories set shared = 0, for_person_id = coalesce(for_person_id, 0) where id = ?');
	db.transaction(() => {
		for (const c of all.filter((x) => picked.has(x.id))) {
			const g = !c.isGroup && c.parentId !== null && !picked.has(c.parentId) ? all.find((x) => x.id === c.parentId) : undefined;
			(shared ? on : g?.shared ? own : off).run(c.id);
		}
	})();
}

/**
 * Neighbours in a new order (a drag): the ids of one level — the categories of a group, or the top level — as they
 * now stand. They take the places they had among themselves, so the other levels are not disturbed.
 */
export function orderCategories(db: Database.Database, ids: unknown) {
	if (!Array.isArray(ids) || !ids.length || ids.some((x) => !Number.isInteger(x))) throw new InputError('Порядок — список категорий');
	const rows = (ids as number[]).map((id) => category(db, id));
	if (new Set(rows.map((r) => r.parentId)).size > 1) throw new InputError('Порядок задаётся внутри одной группы');
	const places = rows.map((r) => r.sortOrder).sort((a, b) => a - b);
	const set = db.prepare('update categories set sort_order = ? where id = ?');
	db.transaction(() => rows.forEach((r, i) => set.run(places[i] === places[i - 1] ? places[i] + i : places[i], r.id)))();
}

/**
 * Several categories removed at once. What never carried a number and nothing points at is deleted for good; what
 * has numbers in any month (or a future expense, or a planned payment under it) goes to the archive — it stays in its
 * months and in the report. A group goes with what stands in it.
 */
export function removeCategories(db: Database.Database, ids: unknown): { deleted: number; archived: number } {
	if (!Array.isArray(ids) || ids.some((x) => !Number.isInteger(x))) throw new InputError('Что убрать — список категорий');
	const all = listCategories(db);
	const picked = new Set<number>();
	for (const id of ids as number[]) {
		const c = all.find((x) => x.id === id);
		if (!c) continue;
		picked.add(c.id);
		if (c.isGroup) for (const k of all.filter((x) => x.parentId === c.id)) picked.add(k.id);
	}
	const used = (id: number) =>
		!!db.prepare('select 1 from category_months where category_id = ? limit 1').get(id) ||
		!!db.prepare('select 1 from category_tag_months where category_id = ? limit 1').get(id) ||
		!!db.prepare('select 1 from goals where category_id = ? limit 1').get(id) ||
		!!db.prepare('select 1 from plan_items where category_id = ? limit 1').get(id) ||
		!!db.prepare('select 1 from merchant_rules where category_id = ? limit 1').get(id) ||
		!!db.prepare('select 1 from expected_payments where category_id = ? limit 1').get(id) ||
		!!db.prepare('select 1 from lines where category_id = ? limit 1').get(id);
	const out = { deleted: 0, archived: 0 };
	db.transaction(() => {
		const archive = db.prepare(`update categories set archived_at = coalesce(archived_at, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) where id = ?`);
		const del = db.prepare('delete from categories where id = ?');
		const kept = new Set<number>();
		// the categories first, then the groups: a group is deleted only when nothing of it had to be kept
		for (const c of all.filter((x) => picked.has(x.id) && !x.isGroup)) {
			if (used(c.id)) {
				archive.run(c.id);
				kept.add(c.id);
				if (c.parentId !== null) kept.add(c.parentId);
				out.archived++;
			} else {
				db.prepare(`delete from comments where key like ?`).run(`cell:${c.id}:%`);
				db.prepare(`delete from comments where key = ?`).run(`cat:${c.id}`);
				dropTags(db, 'cat', c.id);
				del.run(c.id);
				out.deleted++;
			}
		}
		for (const g of all.filter((x) => picked.has(x.id) && x.isGroup)) {
			const left = db.prepare('select count(*) as n from categories where parent_id = ?').get(g.id) as { n: number };
			if (kept.has(g.id) || left.n) archive.run(g.id);
			else {
				db.prepare(`delete from comments where key = ?`).run(`cat:${g.id}`);
				del.run(g.id);
			}
		}
	})();
	return out;
}

/**
 * Two categories become one (2.12.2026: the two people's trees were joined by name, and near-twins are left — «Еда»
 * and «Продукты»): everybody's numbers of `from` are added to `into` month by month, what pointed at it points at
 * `into`, a group's categories move with it, and `from` is gone. Of one kind only: two categories, or two groups.
 */
export function mergeCategories(db: Database.Database, fromId: unknown, intoId: unknown): number {
	const from = category(db, fromId);
	const into = category(db, intoId);
	if (from.id === into.id) throw new InputError('Это одна и та же категория');
	if (from.isGroup !== into.isGroup) throw new InputError('Объединяются две категории или две группы');
	db.transaction(() => {
		const cells = db.prepare('select person_id as pid, month, plan_expr as planExpr, plan, fact_expr as factExpr, fact from category_months where category_id = ?').all(from.id) as { pid: number; month: string; planExpr: string | null; plan: number | null; factExpr: string | null; fact: number | null }[];
		const get = db.prepare('select plan_expr as planExpr, plan, fact_expr as factExpr, fact from category_months where category_id = ? and person_id = ? and month = ?');
		const put = db.prepare(`insert or replace into category_months (category_id, person_id, month, plan_expr, plan, fact_expr, fact) values (?, ?, ?, ?, ?, ?, ?)`);
		// a number with its typed sum: both typed — joined; one of them a bare number — its value stands in the sum
		const add = (a: number | null, ax: string | null, b: number | null, bx: string | null): [string | null, number | null] => {
			if (a === null) return [bx, b];
			if (b === null) return [ax, a];
			return [`${ax ?? String(a / 100)}+${bx ?? String(b / 100)}`, a + b];
		};
		for (const c of cells) {
			const cur = get.get(into.id, c.pid, c.month) as { planExpr: string | null; plan: number | null; factExpr: string | null; fact: number | null } | undefined;
			const [px, pv] = add(cur?.plan ?? null, cur?.planExpr ?? null, c.plan, c.planExpr);
			// the fact holds the journal's records too: only the typed parts are joined, the records go along below
			const typed = (fact: number | null, catId: number): number | null => {
				const rest = fact === null ? null : fact - entriesSum(db, catId, c.pid, c.month);
				return rest || null;
			};
			const [fx, fv] = add(typed(cur?.fact ?? null, into.id), cur?.factExpr ?? null, typed(c.fact, from.id), c.factExpr);
			const records = entriesSum(db, into.id, c.pid, c.month) + entriesSum(db, from.id, c.pid, c.month);
			put.run(into.id, c.pid, c.month, px, pv, fx, fv === null && !records ? null : (fv ?? 0) + records);
		}
		db.prepare('update expenses set category_id = ? where category_id = ?').run(into.id, from.id);
		db.prepare('delete from category_months where category_id = ?').run(from.id);
		db.prepare('update goals set category_id = ? where category_id = ?').run(into.id, from.id);
		db.prepare('update plan_items set category_id = ? where category_id = ?').run(into.id, from.id);
		// the statements' rules, hints, expected payments and lines go along (6.12.2026)
		for (const t of ['merchant_rules', 'expected_payments', 'import_rows', 'lines']) db.prepare(`update ${t} set category_id = ? where category_id = ?`).run(into.id, from.id);
		db.prepare('update or ignore issuer_hints set category_id = ? where category_id = ?').run(into.id, from.id);
		db.prepare('delete from issuer_hints where category_id = ?').run(from.id);
		db.prepare('update categories set parent_id = ? where parent_id = ?').run(into.id, from.id);
		moveCellComments(db, from.id, into.id);
		// the parts under tags go along; where both had a part of one tag, the sums add up
		db.prepare(
			`insert into category_tag_months (category_id, person_id, month, tag_id, plan_expr, plan, fact_expr, fact)
			 select ?, person_id, month, tag_id, plan_expr, plan, fact_expr, fact from category_tag_months where category_id = ?
			 on conflict (category_id, person_id, month, tag_id) do update set
			   plan = coalesce(category_tag_months.plan, 0) + coalesce(excluded.plan, 0), plan_expr = null,
			   fact = coalesce(category_tag_months.fact, 0) + coalesce(excluded.fact, 0), fact_expr = null`
		).run(into.id, from.id);
		db.prepare('delete from category_tag_months where category_id = ?').run(from.id);
		if (from.shared && !into.shared) db.prepare('update categories set shared = 1 where id = ?').run(into.id);
		db.prepare('delete from categories where id = ?').run(from.id);
	})();
	return into.id;
}

/** The usual tree for a family that has no categories yet, in the language of the screen */
export function seedCategories(db: Database.Database, lang: unknown): number {
	if (db.prepare('select 1 from categories').get()) throw new InputError('Категории уже есть');
	const k = lang === 'he' ? 1 : 0;
	let n = 0;
	db.transaction(() => {
		for (const g of STARTER) {
			const gid = saveCategory(db, { isGroup: true, name: g.name[k] });
			for (const it of g.items) saveCategory(db, { parentId: gid, name: it[k] }), n++;
		}
	})();
	return n;
}
