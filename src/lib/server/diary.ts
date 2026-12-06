import type Database from 'better-sqlite3';
import { DIARY_KINDS, categoryLabel, expenseLabel, isTask, labelSum, parseSubject, type DiaryEntry, type DiaryKind } from '../diary.js';
import { cleanRich, richText } from '../rich.js';
import { InputError } from './budget.js';

/** The diary on the server (5.12.2026): entries, what each is about, threads, what is open. */

const COLS = `id, created_at as createdAt, updated_at as updatedAt, person_id as personId, kind, body, subject, subject_label as subjectLabel,
	parent_id as parentId, done_at as doneAt, archived_at as archivedAt`;
type Row = Omit<DiaryEntry, 'answers' | 'lastAt' | 'subjectHref' | 'subjectGone'>;

/** what a subject is called now and where it leads; null — the thing is no more */
export function subjectNow(db: Database.Database, subject: string | null): { label: string; href: string } | null {
	const s = parseSubject(subject);
	if (!s) return null;
	if (s.type === 'month') return { label: s.ref, href: `/categories?m=${s.ref}` };
	if (s.type === 'category') {
		const c = db.prepare('select c.name, p.name as parent from categories c left join categories p on p.id = c.parent_id where c.id = ?').get(Number(s.ref)) as { name: string; parent: string | null } | undefined;
		return c ? { label: categoryLabel(c.name, c.parent, s.month), href: s.month ? `/categories?m=${s.month}` : '/categories' } : null;
	}
	if (s.type === 'goal') {
		const g = db.prepare('select name, amount from goals where id = ?').get(Number(s.ref)) as { name: string; amount: number } | undefined;
		return g ? { label: `${g.name} · ${labelSum(g.amount)}`, href: '/future' } : null;
	}
	const e = db
		.prepare(
			`select e.month, e.date, e.amount, e.note, c.name as category, g.name as parent, p.name as person
			from expenses e join categories c on c.id = e.category_id left join categories g on g.id = c.parent_id left join people p on p.id = e.person_id where e.id = ?`
		)
		.get(Number(s.ref)) as { month: string; date: string; amount: number; note: string | null; category: string; parent: string | null; person: string | null } | undefined;
	return e ? { label: expenseLabel(e, e.category, e.parent, e.person), href: `/categories?m=${e.month}#journal` } : null;
}

/**
 * What is marked and still waits (6.12.2026): the open tasks by their subject — a category, a group, an expense —
 * so that the screens show a mark beside it. An answer is a part of its thread and is not counted.
 */
export function openSubjects(db: Database.Database): Record<string, number> {
	const rows = db.prepare(`select subject, count(*) as n from diary_entries where parent_id is null and kind <> 'note' and done_at is null and archived_at is null and subject is not null group by subject`).all() as { subject: string; n: number }[];
	return Object.fromEntries(rows.map((r) => [r.subject, r.n]));
}

export interface DiaryFilter {
	q?: string | null;
	kind?: string | null;
	/** only what waits: tasks not done */
	open?: boolean;
	subject?: string | null;
	/** the archived too, among the rest */
	archived?: boolean;
	personId?: number | null;
}

/** The threads, the one spoken in last — first; each with its answers */
export function listDiary(db: Database.Database, f: DiaryFilter = {}): DiaryEntry[] {
	const rows = db.prepare(`select ${COLS} from diary_entries ${f.archived ? '' : 'where archived_at is null'} order by created_at, id`).all() as Row[];
	const cache = new Map<string, ReturnType<typeof subjectNow>>();
	const view = (r: Row): DiaryEntry => {
		if (r.subject && !cache.has(r.subject)) cache.set(r.subject, subjectNow(db, r.subject));
		const now = r.subject ? cache.get(r.subject)! : null;
		return { ...r, subjectLabel: now?.label ?? r.subjectLabel, subjectHref: now?.href ?? null, subjectGone: !!r.subject && !now, answers: [], lastAt: r.createdAt };
	};
	const all = new Map(rows.map((r) => [r.id, view(r)]));
	const roots: DiaryEntry[] = [];
	for (const e of all.values()) {
		const parent = e.parentId ? all.get(e.parentId) : undefined;
		if (parent) {
			parent.answers.push(e);
			if (e.createdAt > parent.lastAt) parent.lastAt = e.createdAt;
		} else if (!e.parentId) roots.push(e);
	}
	const words = (f.q ?? '').toLocaleLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
	const text = (e: DiaryEntry) => `${richText(e.body)} ${e.subjectLabel ?? ''}`.toLocaleLowerCase();
	const waits = (e: DiaryEntry) => isTask(e.kind) && !e.doneAt && !e.archivedAt;
	return roots
		.filter((e) => {
			const thread = [e, ...e.answers];
			// a thread is of the kind of its first entry (its answers are plain words)
			if (f.kind && e.kind !== f.kind) return false;
			if (f.open && !thread.some(waits)) return false;
			if (f.subject && e.subject !== f.subject) return false;
			if (f.personId && e.personId !== null && e.personId !== f.personId) return false;
			return words.every((w) => thread.some((x) => text(x).includes(w)));
		})
		.sort((a, b) => b.lastAt.localeCompare(a.lastAt) || b.id - a.id);
}

/** A new entry or an answer, or a change of an entry's words, kind or subject */
export function saveEntry(db: Database.Database, b: Record<string, unknown>): number {
	const cur = b.id === undefined ? null : (db.prepare(`select ${COLS} from diary_entries where id = ?`).get(b.id) as Row | undefined);
	if (b.id !== undefined && !cur) throw new InputError('Записи нет');
	const set: Record<string, unknown> = {};
	if (!cur || b.body !== undefined) {
		const body = cleanRich(b.body);
		if (!body) throw new InputError('Напиши хоть слово');
		set.body = body;
	}
	if (b.kind !== undefined || !cur) {
		const kind = (b.kind ?? 'note') as DiaryKind;
		if (!(DIARY_KINDS as readonly string[]).includes(kind)) throw new InputError('Нет такого вида записи');
		set.kind = kind;
	}
	if (b.subject !== undefined) {
		if (b.subject === null || b.subject === '') ((set.subject = null), (set.subject_label = null));
		else {
			const now = subjectNow(db, String(b.subject));
			if (!now) throw new InputError('Того, о чём запись, нет');
			set.subject = String(b.subject);
			set.subject_label = now.label;
		}
	}
	if (b.personId !== undefined) {
		if (b.personId !== null && (!Number.isInteger(b.personId) || !db.prepare('select 1 from people where id = ?').get(b.personId))) throw new InputError('Нет такого человека');
		set.person_id = b.personId;
	}
	if (!cur) {
		if (b.parentId !== undefined && b.parentId !== null) {
			const parent = db.prepare('select id, parent_id as parentId, subject, subject_label as label from diary_entries where id = ?').get(b.parentId) as { id: number; parentId: number | null; subject: string | null; label: string | null } | undefined;
			if (!parent) throw new InputError('Записи, на которую отвечаешь, нет');
			// an answer to an answer continues the same thread
			set.parent_id = parent.parentId ?? parent.id;
		}
		const keys = Object.keys(set);
		return Number(db.prepare(`insert into diary_entries (${keys.join(', ')}) values (${keys.map(() => '?').join(', ')})`).run(...keys.map((k) => set[k])).lastInsertRowid);
	}
	set.updated_at = new Date().toISOString();
	const keys = Object.keys(set);
	db.prepare(`update diary_entries set ${keys.map((k) => `${k} = ?`).join(', ')} where id = ?`).run(...keys.map((k) => set[k]), cur.id);
	return cur.id;
}

const must = (db: Database.Database, id: unknown) => {
	if (!db.prepare('select 1 from diary_entries where id = ?').get(id)) throw new InputError('Записи нет');
};
/** done — or open again */
export function setDone(db: Database.Database, id: unknown, done: boolean) {
	must(db, id);
	db.prepare('update diary_entries set done_at = ? where id = ?').run(done ? new Date().toISOString() : null, id);
}
/** into the archive — or back; a thread goes with its first entry */
export function archiveEntry(db: Database.Database, id: unknown, on: boolean) {
	must(db, id);
	db.prepare('update diary_entries set archived_at = ? where id = ? or parent_id = ?').run(on ? new Date().toISOString() : null, id, id);
}
/** for good: only what is in the archive already */
export function deleteEntry(db: Database.Database, id: unknown) {
	const r = db.prepare('select archived_at as a from diary_entries where id = ?').get(id) as { a: string | null } | undefined;
	if (!r) throw new InputError('Записи нет');
	if (!r.a) throw new InputError('Сначала — в архив');
	db.prepare('delete from diary_entries where id = ? or parent_id = ?').run(id, id);
}

/** what waits in the diary: tasks not done */
export const openCount = (db: Database.Database) =>
	(db.prepare(`select count(*) as n from diary_entries where kind <> 'note' and done_at is null and archived_at is null`).get() as { n: number }).n;
