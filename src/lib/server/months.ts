import type Database from 'better-sqlite3';
import { addMonths, isMonth } from '../money.js';
import type { MonthState } from '../month.js';
import { InputError } from './budget.js';
import { cleanRich, PAD_MAX } from '../rich.js';
import { cleanReserves, type Reserve } from '../sim.js';

/** The month's phases on the server: approving its plan, closing it, its conclusions — and what each forbids. */

const NOW = `strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`;

export function monthState(db: Database.Database, month: unknown): MonthState {
	if (!isMonth(month)) throw new InputError('month must be YYYY-MM');
	const r = db.prepare('select approved_at as approvedAt, closed_at as closedAt, note from month_states where month = ?').get(month) as MonthState | undefined;
	return r ?? { approvedAt: null, closedAt: null, note: null };
}
const put = (db: Database.Database, month: string, set: string, ...args: unknown[]) =>
	db.prepare(`insert into month_states (month) values (?) on conflict (month) do nothing`).run(month) && db.prepare(`update month_states set ${set}, updated_at = ${NOW} where month = ?`).run(...args, month);

/**
 * The plan is approved: from now on the month counts what happens, and every cell remembers what was approved —
 * the plan of one switched off is nothing. A plan changed later is seen against it.
 */
export function approvePlan(db: Database.Database, month: unknown) {
	const st = monthState(db, month);
	if (st.closedAt) throw new InputError('Месяц закрыт: откройте его, чтобы менять');
	if (!db.prepare('select 1 from category_months where month = ? and plan is not null').get(month)) throw new InputError('Утверждать нечего: в этом месяце нет плана');
	db.transaction(() => {
		put(db, month as string, `approved_at = ${NOW}`);
		db.prepare('update category_months set plan0 = case when off then 0 else coalesce(plan, 0) end where month = ?').run(month);
	})();
}
/** Approved by mistake: the month is planned again, and what was remembered is forgotten */
export function unapprovePlan(db: Database.Database, month: unknown) {
	if (monthState(db, month).closedAt) throw new InputError('Месяц закрыт: откройте его, чтобы менять');
	db.transaction(() => {
		put(db, month as string, 'approved_at = null');
		db.prepare('update category_months set plan0 = null where month = ?').run(month);
	})();
}
const clean = (v: unknown) => (typeof v === 'string' ? v.trim().slice(0, 4000) : '') || null;
/** The month is closed with its conclusions: nothing of it is changed until it is opened again */
export function closeMonth(db: Database.Database, month: unknown, note?: unknown) {
	monthState(db, month);
	if (note !== undefined) put(db, month as string, 'note = ?', clean(note));
	put(db, month as string, `closed_at = ${NOW}`);
}
export function reopenMonth(db: Database.Database, month: unknown) {
	monthState(db, month);
	put(db, month as string, 'closed_at = null');
}
/** The conclusions may be written at any time, of a closed month too */
export function setMonthNote(db: Database.Database, month: unknown, note: unknown) {
	monthState(db, month);
	put(db, month as string, 'note = ?', clean(note));
}
/**
 * The month's notepad (owner 10.12.2026: «не было куда записать контрольные суммы»): formatted words of its own, the
 * same whichever person is looked at, written in a closed month too — they change no number.
 */
export function monthPad(db: Database.Database, month: unknown): string | null {
	if (!isMonth(month)) throw new InputError('month must be YYYY-MM');
	return (db.prepare('select pad from month_states where month = ?').get(month) as { pad: string | null } | undefined)?.pad ?? null;
}
export function setMonthPad(db: Database.Database, month: unknown, pad: unknown) {
	monthState(db, month);
	const html = cleanRich(pad, PAD_MAX);
	put(db, month as string, 'pad = ?', html);
	return html;
}

/**
 * The sums already on the common account for the month, set by hand with why (the owner 11.12.2026: «выставить сумму
 * самому с объяснением»): each lowers its person's transfer in the simulator. The month's own; none by default.
 */
export function monthReserves(db: Database.Database, month: unknown): Reserve[] {
	if (!isMonth(month)) throw new InputError('month must be YYYY-MM');
	const raw = (db.prepare('select reserves from month_states where month = ?').get(month) as { reserves: string | null } | undefined)?.reserves;
	try {
		return cleanReserves(JSON.parse(raw ?? '[]'));
	} catch {
		return [];
	}
}
export function setMonthReserves(db: Database.Database, month: unknown, list: unknown): Reserve[] {
	monthState(db, month);
	const people = new Set((db.prepare('select id from people').all() as { id: number }[]).map((p) => p.id));
	const clean = cleanReserves(list).filter((r) => people.has(r.personId));
	put(db, month as string, 'reserves = ?', clean.length ? JSON.stringify(clean) : null);
	return clean;
}

/** The conclusions of the month before: read again when this one is planned */
export function prevNote(db: Database.Database, month: string): { month: string; note: string } | null {
	const m = addMonths(month, -1);
	const note = monthState(db, m).note;
	return note ? { month: m, note } : null;
}

/** A closed month takes no numbers */
export function assertOpen(db: Database.Database, month: unknown) {
	if (monthState(db, month).closedAt) throw new InputError('Месяц закрыт: откройте его, чтобы менять');
}
/**
 * What a request may not do to its month: nothing to a closed one; to an approved plan — nothing unless the plan
 * was opened on purpose (`planOpen`). The fact, the tick «paid» and the journal stay free while the month runs.
 */
export function guardMonth(db: Database.Database, b: Record<string, unknown>) {
	const writes = ['cell', 'tagcell', 'copyPlan', 'half'];
	if (!writes.includes(b.action as string)) return;
	const st = monthState(db, b.month);
	if (st.closedAt) throw new InputError('Месяц закрыт: откройте его, чтобы менять');
	const plans = b.action === 'copyPlan' || b.action === 'half' || b.planExpr !== undefined || b.off !== undefined;
	if (plans && st.approvedAt && b.planOpen !== true) throw new InputError('План утверждён: откройте план, чтобы изменить его');
}
