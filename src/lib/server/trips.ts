import type Database from 'better-sqlite3';
import { evalAmount, isMonth } from '../money.js';
import { TRIP_ARTICLES, tripSummary, type Article, type Fact, type Trip } from '../trips.js';
import { InputError, listPeople } from './budget.js';

/** Stage 7 on the server: trips, their articles and what was paid. */

const TRIP = `select id, name, month, currency, rate, note, goal_id as goalId from trips`;
const ART = `select id, trip_id as tripId, name, plan_expr as planExpr, plan, sort_order as sortOrder from trip_articles`;
const FACT = `select f.article_id as articleId, f.person_id as personId, f.ils_expr as ilsExpr, f.ils, f.cur_expr as curExpr, f.cur from trip_facts f join trip_articles a on a.id = f.article_id`;

/** Every trip with its totals, the latest first */
export function listTrips(db: Database.Database) {
	const people = listPeople(db);
	const trips = db.prepare(`${TRIP} order by month desc, id desc`).all() as Trip[];
	const arts = db.prepare(ART).all() as Article[];
	const facts = db.prepare(FACT).all() as Fact[];
	return {
		people,
		trips: trips.map((t) => {
			const s = tripSummary(t, arts.filter((a) => a.tripId === t.id), facts, people.map((p) => p.id));
			return { ...t, plan: s.plan, fact: s.fact, paid: s.paid };
		})
	};
}

export function getTrip(db: Database.Database, id: number) {
	const trip = db.prepare(`${TRIP} where id = ?`).get(id) as Trip | undefined;
	if (!trip) throw new InputError('Поездка не найдена');
	const goal = trip.goalId ? (db.prepare('select id, name, amount, saved, done_at as doneAt from goals where id = ?').get(trip.goalId) as { id: number; name: string; amount: number; saved: number; doneAt: string | null } | undefined) : undefined;
	return {
		people: listPeople(db),
		trip,
		articles: db.prepare(`${ART} where trip_id = ? order by sort_order, id`).all(id) as Article[],
		facts: db.prepare(`${FACT} where a.trip_id = ?`).all(id) as Fact[],
		goal: goal ?? null
	};
}

const expr = (v: unknown, what: string) => {
	const text = v === null || v === undefined ? '' : String(v).trim().slice(0, 2000);
	const value = evalAmount(text);
	if (text && value === null) throw new InputError(`${what} — число или сумма чисел: 120+35.5`);
	return { text: text || null, value };
};

/** A new trip (with the usual articles in the screen's language) or a change of one */
export function saveTrip(db: Database.Database, b: Record<string, unknown>): number {
	const cur = b.id === undefined ? null : (db.prepare(`${TRIP} where id = ?`).get(b.id) as Trip | undefined);
	if (b.id !== undefined && !cur) throw new InputError('Поездка не найдена');
	const set: Record<string, unknown> = {};
	if (!cur || b.name !== undefined) {
		const name = String(b.name ?? '').trim();
		if (!name || name.length > 120) throw new InputError('Название — до 120 знаков');
		set.name = name;
	}
	if (!cur || b.month !== undefined) {
		if (!isMonth(b.month)) throw new InputError('Нужен месяц');
		set.month = b.month;
	}
	if (b.currency !== undefined) {
		const c = String(b.currency).trim().toUpperCase();
		if (!/^[A-Z]{3}$/.test(c)) throw new InputError('Валюта — три буквы: EUR, USD');
		set.currency = c;
	}
	if (b.rate !== undefined) {
		const r = Number(String(b.rate).replace(',', '.'));
		if (!Number.isFinite(r) || r < 0 || r > 1000) throw new InputError('Курс — число');
		set.rate = r;
	}
	if (b.note !== undefined) set.note = typeof b.note === 'string' && b.note.trim() ? b.note.trim().slice(0, 1000) : null;
	if (b.goalId !== undefined) set.goal_id = b.goalId === null ? null : Number(b.goalId);
	if (cur) {
		const keys = Object.keys(set);
		if (keys.length) db.prepare(`update trips set ${keys.map((k) => `${k} = ?`).join(', ')} where id = ?`).run(...keys.map((k) => set[k]), cur.id);
		return cur.id;
	}
	return db.transaction(() => {
		const keys = Object.keys(set);
		const id = Number(db.prepare(`insert into trips (${keys.join(', ')}) values (${keys.map(() => '?').join(', ')})`).run(...keys.map((k) => set[k])).lastInsertRowid);
		const add = db.prepare('insert into trip_articles (trip_id, name, sort_order) values (?, ?, ?)');
		TRIP_ARTICLES.forEach((a, i) => add.run(id, a[b.lang === 'he' ? 1 : 0], i + 1));
		return id;
	})();
}

/** The trip goes with its articles and what was paid on them */
export function deleteTrip(db: Database.Database, id: unknown) {
	db.transaction(() => {
		db.prepare('delete from trip_facts where article_id in (select id from trip_articles where trip_id = ?)').run(id);
		db.prepare('delete from trip_articles where trip_id = ?').run(id);
		db.prepare('delete from trips where id = ?').run(id);
	})();
}

export function saveArticle(db: Database.Database, b: Record<string, unknown>): number {
	if (b.id === undefined) {
		if (!db.prepare('select 1 from trips where id = ?').get(b.tripId)) throw new InputError('Поездка не найдена');
		const name = String(b.name ?? '').trim();
		if (!name || name.length > 80) throw new InputError('Название — до 80 знаков');
		const n = (db.prepare('select coalesce(max(sort_order), 0) as n from trip_articles where trip_id = ?').get(b.tripId) as { n: number }).n;
		return Number(db.prepare('insert into trip_articles (trip_id, name, sort_order) values (?, ?, ?)').run(b.tripId, name, n + 1).lastInsertRowid);
	}
	if (!db.prepare('select 1 from trip_articles where id = ?').get(b.id)) throw new InputError('Статья не найдена');
	if (b.remove === true) {
		db.prepare('delete from trip_facts where article_id = ?').run(b.id);
		db.prepare('delete from trip_articles where id = ?').run(b.id);
		return Number(b.id);
	}
	if (b.name !== undefined) {
		const name = String(b.name ?? '').trim();
		if (!name || name.length > 80) throw new InputError('Название — до 80 знаков');
		db.prepare('update trip_articles set name = ? where id = ?').run(name, b.id);
	}
	if (b.planExpr !== undefined) {
		const p = expr(b.planExpr, 'План');
		db.prepare('update trip_articles set plan_expr = ?, plan = ? where id = ?').run(p.text, p.value, b.id);
	}
	return Number(b.id);
}

/** What a person paid on an article: shekels, the currency, or both; emptied — the row goes */
export function setFact(db: Database.Database, b: Record<string, unknown>) {
	if (!db.prepare('select 1 from trip_articles where id = ?').get(b.articleId)) throw new InputError('Статья не найдена');
	if (!db.prepare('select 1 from people where id = ?').get(b.personId)) throw new InputError('Нет такого человека');
	const cur = db.prepare('select ils_expr as ilsExpr, ils, cur_expr as curExpr, cur from trip_facts where article_id = ? and person_id = ?').get(b.articleId, b.personId) as Omit<Fact, 'articleId' | 'personId'> | undefined;
	const next = { ilsExpr: cur?.ilsExpr ?? null, ils: cur?.ils ?? null, curExpr: cur?.curExpr ?? null, cur: cur?.cur ?? null };
	for (const k of ['ils', 'cur'] as const) {
		if (b[`${k}Expr`] === undefined) continue;
		const e = expr(b[`${k}Expr`], k === 'ils' ? 'Сумма' : 'Сумма в валюте');
		next[`${k}Expr`] = e.text;
		next[k] = e.value;
	}
	if (next.ils === null && next.cur === null) db.prepare('delete from trip_facts where article_id = ? and person_id = ?').run(b.articleId, b.personId);
	else
		db.prepare(
			`insert into trip_facts (article_id, person_id, ils_expr, ils, cur_expr, cur) values (@a, @p, @ilsExpr, @ils, @curExpr, @cur)
			 on conflict (article_id, person_id) do update set ils_expr = @ilsExpr, ils = @ils, cur_expr = @curExpr, cur = @cur`
		).run({ a: b.articleId, p: b.personId, ...next });
}
