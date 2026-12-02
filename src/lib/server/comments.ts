import type Database from 'better-sqlite3';
import { InputError } from './budget.js';

/**
 * Comments on numbers (2.12.2026): a text kept beside a number, by the number's key. And on a category itself
 * (owner 3.12.2026: «писать комментарии и самой категории») — `cat:<id>`, the same for every month.
 */

const KEY = /^(cell|trip|cat):[a-z0-9:-]{1,80}$/;

export const listComments = (db: Database.Database): Record<string, string> =>
	Object.fromEntries((db.prepare('select key, text from comments').all() as { key: string; text: string }[]).map((r) => [r.key, r.text]));

/** The comment of a number is this text from now on; an empty text removes it */
export function setComment(db: Database.Database, key: unknown, text: unknown): string | null {
	if (typeof key !== 'string' || !KEY.test(key)) throw new InputError('Комментарий: неизвестное место');
	const t = typeof text === 'string' ? text.trim().slice(0, 2000) : '';
	if (!t) {
		db.prepare('delete from comments where key = ?').run(key);
		return null;
	}
	db.prepare(`insert into comments (key, text) values (?, ?) on conflict (key) do update set text = excluded.text, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`).run(key, t);
	return t;
}

/** The comments of a category's numbers go with them when it becomes another: where both have one, both are kept */
export function moveCellComments(db: Database.Database, fromId: number, intoId: number) {
	const rows = db.prepare(`select key, text from comments where key like ? or key = ?`).all(`cell:${fromId}:%`, `cat:${fromId}`) as { key: string; text: string }[];
	for (const r of rows) {
		const to = r.key === `cat:${fromId}` ? `cat:${intoId}` : r.key.replace(`cell:${fromId}:`, `cell:${intoId}:`);
		const have = db.prepare('select text from comments where key = ?').get(to) as { text: string } | undefined;
		setComment(db, to, have ? `${have.text}\n${r.text}` : r.text);
		db.prepare('delete from comments where key = ?').run(r.key);
	}
}
