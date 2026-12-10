import type Database from 'better-sqlite3';
import { CARRIES, CARRY_DEFAULT, carried, isSection, type Carry, type Line, type Section } from '../balance.js';
import { CALENDAR, evalAmount, isMonth, isPeriod, type Period } from '../money.js';
import { palette } from '../palette.js';

/** The month's preliminary balance on the server: people, their accounts and cards, the lines of a month. */

export class InputError extends Error {}

export interface Person {
	id: number;
	name: string;
	color: string;
}
export interface Account {
	id: number;
	personId: number;
	kind: 'card' | 'bank' | 'cash';
	name: string;
	joint: boolean;
	archived: boolean;
	/** a card's last four digits, as its statements show it */
	last4: string | null;
}

const LINE = `select id, month, person_id as personId, section, account_id as accountId, label, expr, amount, transfer_to as transferTo,
	settles, covers, carry, note, sort_order as sortOrder, category_id as categoryId, no_link as noLink from lines`;
type RawLine = Omit<Line, 'settles' | 'covers' | 'noLink'> & { settles: number; covers: number; noLink: number };
const line = (r: RawLine): Line => ({ ...r, settles: !!r.settles, covers: !!r.covers, noLink: !!r.noLink });

/** When the family's month starts, and which calendar month names it; the calendar month until they say otherwise */
export function getPeriod(db: Database.Database): Period {
	const r = db.prepare(`select value from settings where key = 'period'`).get() as { value: string } | undefined;
	try {
		const v = r ? JSON.parse(r.value) : null;
		return isPeriod(v) ? v : CALENDAR;
	} catch {
		return CALENDAR;
	}
}
export function setPeriod(db: Database.Database, v: unknown) {
	if (!isPeriod(v)) throw new InputError('Месяц начинается с числа от 1 до 28 и называется по месяцу начала или конца');
	db.prepare(`insert into settings (key, value) values ('period', ?) on conflict (key) do update set value = excluded.value`).run(JSON.stringify({ day: v.day, naming: v.naming }));
}

export const listPeople = (db: Database.Database) => db.prepare('select id, name, color from people order by sort_order, id').all() as Person[];
export function listAccounts(db: Database.Database, withArchived = false): Account[] {
	const rows = db
		.prepare(`select id, person_id as personId, kind, name, joint, last4, archived_at as archivedAt from accounts ${withArchived ? '' : 'where archived_at is null'} order by sort_order, id`)
		.all() as (Omit<Account, 'joint' | 'archived'> & { joint: number; archivedAt: string | null })[];
	return rows.map(({ archivedAt, ...r }) => ({ ...r, joint: !!r.joint, archived: archivedAt !== null }));
}
export const monthLines = (db: Database.Database, month: string) => (db.prepare(`${LINE} where month = ? order by sort_order, id`).all(month) as RawLine[]).map(line);

/** A month as the screen needs it: its lines, and the months around it that have any */
export function getMonth(db: Database.Database, month: string) {
	if (!isMonth(month)) throw new InputError('month must be YYYY-MM');
	const months = (db.prepare('select distinct month from lines order by month').all() as { month: string }[]).map((r) => r.month);
	return { month, people: listPeople(db), accounts: listAccounts(db), lines: monthLines(db, month), months, source: months.filter((m) => m < month).at(-1) ?? null };
}

const insert = (db: Database.Database) =>
	db.prepare(`insert into lines (month, person_id, section, account_id, label, expr, amount, transfer_to, carry, note, sort_order, category_id, no_link)
	            values (@month, @personId, @section, @accountId, @label, @expr, @amount, @transferTo, @carry, @note, @sortOrder, @categoryId, @noLink)`);

/**
 * Starts a month: what the latest earlier month hands on (standing orders with their sums, cards and incomes as
 * empty lines), then a line for every card that has none yet and «на счёте» for every bank account.
 */
export function openMonth(db: Database.Database, month: string): Line[] {
	if (!isMonth(month)) throw new InputError('month must be YYYY-MM');
	db.transaction(() => {
		const add = insert(db);
		if (!monthLines(db, month).length) {
			const prev = (db.prepare('select max(month) as m from lines where month < ?').get(month) as { m: string | null }).m;
			if (prev) for (const l of carried(monthLines(db, prev), month)) add.run({ ...l, noLink: l.noLink ? 1 : 0 });
		}
		const have = new Set(monthLines(db, month).map((l) => l.accountId));
		let n = (db.prepare('select coalesce(max(sort_order), 0) as n from lines where month = ?').get(month) as { n: number }).n;
		for (const a of listAccounts(db)) {
			if (have.has(a.id) || a.kind === 'cash') continue;
			const section: Section = a.kind === 'card' ? 'cards' : 'start';
			add.run({ month, personId: a.personId, section, accountId: a.id, label: a.name, expr: null, amount: null, transferTo: null, carry: 'label', note: null, sortOrder: ++n, categoryId: null, noLink: 0 });
		}
	})();
	return monthLines(db, month);
}

function personId(db: Database.Database, v: unknown): number {
	if (!Number.isInteger(v) || !db.prepare('select 1 from people where id = ?').get(v)) throw new InputError('Нет такого человека');
	return v as number;
}

export function addLine(db: Database.Database, b: Record<string, unknown>): Line {
	if (!isMonth(b.month)) throw new InputError('month must be YYYY-MM');
	if (!isSection(b.section)) throw new InputError('Неверный раздел');
	const pid = personId(db, b.personId);
	const n = (db.prepare('select coalesce(max(sort_order), 0) as n from lines where month = ?').get(b.month) as { n: number }).n;
	const id = insert(db).run({ month: b.month, personId: pid, section: b.section, accountId: null, label: '', expr: null, amount: null, transferTo: null, carry: CARRY_DEFAULT[b.section], note: null, sortOrder: n + 1, categoryId: null, noLink: 0 }).lastInsertRowid;
	return editLine(db, Number(id), b);
}

/** Changes what is given: label, the typed amount (its value is counted here), where it is passed, what it hands on */
export function editLine(db: Database.Database, id: number, b: Record<string, unknown>): Line {
	const cur = db.prepare(`${LINE} where id = ?`).get(id) as RawLine | undefined;
	if (!cur) throw new InputError('Строка не найдена');
	const set: Record<string, unknown> = {};
	if (b.label !== undefined) set.label = String(b.label ?? '').trim().slice(0, 200);
	if (b.expr !== undefined) {
		const text = b.expr === null ? '' : String(b.expr).trim().slice(0, 1000);
		const value = evalAmount(text);
		if (text && value === null) throw new InputError('Сумма — число или сумма чисел: 120+35.5');
		set.expr = text || null;
		// the section gives the sign: a typed minus on an expense is a refund, kept as typed
		set.amount = value;
	}
	if (b.transferTo !== undefined) {
		const to = b.transferTo === null ? null : personId(db, b.transferTo);
		if (to === cur.personId) throw new InputError('Передать можно только другому');
		set.transfer_to = to;
		// not a transfer any more — it settles nothing
		if (to === null) set.settles = 0;
	}
	if (b.settles !== undefined) set.settles = b.settles && (set.transfer_to ?? cur.transferTo) !== null && set.transfer_to !== null ? 1 : 0;
	// already on the common account: only a line that adds — money on the accounts or an income
	if (b.covers !== undefined) set.covers = b.covers === true && (cur.section === 'start' || cur.section === 'income') ? 1 : 0;
	if (b.carry !== undefined) {
		if (!CARRIES.includes(b.carry as Carry)) throw new InputError('Неверное «в следующий месяц»');
		set.carry = b.carry;
	}
	if (b.note !== undefined) set.note = typeof b.note === 'string' && b.note.trim() ? b.note.trim().slice(0, 1000) : null;
	if (b.categoryId !== undefined) {
		if (b.categoryId !== null && !db.prepare('select 1 from categories where id = ? and is_group = 0').get(b.categoryId)) throw new InputError('Выберите категорию');
		set.category_id = b.categoryId;
		if (b.categoryId !== null) set.no_link = 0;
	}
	if (b.noLink !== undefined) {
		set.no_link = b.noLink ? 1 : 0;
		if (b.noLink) set.category_id = null;
	}
	if (b.section !== undefined && b.id !== undefined) {
		if (!isSection(b.section)) throw new InputError('Неверный раздел');
		set.section = b.section;
		// moved to a section that spends: it covers nothing
		if (b.section !== 'start' && b.section !== 'income') set.covers = 0;
	}
	const cols = Object.keys(set);
	if (cols.length) db.prepare(`update lines set ${cols.map((c) => `${c} = ?`).join(', ')}, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') where id = ?`).run(...cols.map((c) => set[c]), id);
	return line(db.prepare(`${LINE} where id = ?`).get(id) as RawLine);
}

export function deleteLine(db: Database.Database, id: number) {
	db.prepare('delete from lines where id = ?').run(id);
}

// ── people and accounts ────────────────────────────────────────────────────

export function savePerson(db: Database.Database, id: number, b: Record<string, unknown>) {
	personId(db, id);
	if (b.name !== undefined) {
		const name = String(b.name ?? '').trim();
		if (!name || name.length > 40) throw new InputError('Имя — до 40 знаков');
		db.prepare('update people set name = ? where id = ?').run(name, id);
	}
	if (b.color !== undefined) {
		if (typeof b.color !== 'string' || !(b.color in palette)) throw new InputError('Такого цвета нет');
		db.prepare('update people set color = ? where id = ?').run(b.color, id);
	}
}

const KINDS = ['card', 'bank', 'cash'];
export function saveAccount(db: Database.Database, b: Record<string, unknown>): number {
	const name = String(b.name ?? '').trim();
	if (b.id === undefined || b.name !== undefined) if (!name || name.length > 80) throw new InputError('Название — до 80 знаков');
	if (b.id === undefined) {
		if (!KINDS.includes(b.kind as string)) throw new InputError('Счёт, карта или наличные');
		const n = (db.prepare('select coalesce(max(sort_order), 0) as n from accounts').get() as { n: number }).n;
		return Number(db.prepare('insert into accounts (person_id, kind, name, joint, sort_order) values (?, ?, ?, ?, ?)').run(personId(db, b.personId), b.kind, name, b.joint ? 1 : 0, n + 1).lastInsertRowid);
	}
	const id = Number(b.id);
	if (!db.prepare('select 1 from accounts where id = ?').get(id)) throw new InputError('Счёт не найден');
	if (b.name !== undefined) db.prepare('update accounts set name = ? where id = ?').run(name, id);
	if (b.personId !== undefined) db.prepare('update accounts set person_id = ? where id = ?').run(personId(db, b.personId), id);
	if (b.kind !== undefined) {
		if (!KINDS.includes(b.kind as string)) throw new InputError('Счёт, карта или наличные');
		db.prepare('update accounts set kind = ? where id = ?').run(b.kind, id);
	}
	if (b.joint !== undefined) db.prepare('update accounts set joint = ? where id = ?').run(b.joint ? 1 : 0, id);
	if (b.last4 !== undefined) {
		const v = b.last4 === null || b.last4 === '' ? null : String(b.last4);
		if (v !== null && !/^\d{4}$/.test(v)) throw new InputError('Карта — последние 4 цифры');
		// one number — one card: a card reissued takes it from the old one
		if (v !== null) db.prepare('update accounts set last4 = null where last4 = ? and id <> ?').run(v, id);
		db.prepare('update accounts set last4 = ? where id = ?').run(v, id);
	}
	if (b.archived !== undefined) db.prepare('update accounts set archived_at = ? where id = ?').run(b.archived ? new Date().toISOString() : null, id);
	return id;
}
