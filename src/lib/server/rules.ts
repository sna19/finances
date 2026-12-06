import type Database from 'better-sqlite3';
import { InputError } from './budget.js';
import { listCategories } from './frame.js';

/**
 * The rules «merchant → category» on their own screen (6.12.2026, the spec «Экран „Правила“»): every merchant the
 * statements have taught, its category, whether it is asked every time, the owner's note, how often and when it last
 * answered. A change works for the imports to come and for the lines not written yet; written records stay.
 */
export interface RuleRow {
	id: number;
	key: string;
	card: string | null;
	categoryId: number | null;
	ask: boolean;
	note: string | null;
	sample: string | null;
	hits: number;
	lastSeen: string | null;
	createdAt: string;
}

export function listRules(db: Database.Database): RuleRow[] {
	const rows = db
		.prepare(`select id, key, card, category_id as categoryId, ask, note, sample, hits, last_seen as lastSeen, created_at as createdAt from merchant_rules order by coalesce(sample, key) collate nocase`)
		.all() as (Omit<RuleRow, 'ask'> & { ask: number })[];
	return rows.map((r) => ({ ...r, ask: !!r.ask }));
}

const ids = (v: unknown): number[] => (Array.isArray(v) ? v.filter((x): x is number => Number.isInteger(x)) : []);
const category = (db: Database.Database, v: unknown) => {
	if (v === null) return null;
	if (!db.prepare('select 1 from categories where id = ? and is_group = 0').get(v)) throw new InputError('Выберите категорию');
	return v as number;
};

/** One rule changed: its category, «ask always», the note, the card it is for */
export function saveRule(db: Database.Database, b: Record<string, unknown>) {
	const r = db.prepare('select id from merchant_rules where id = ?').get(b.id);
	if (!r) throw new InputError('Правило не найдено');
	const sets: string[] = [];
	const args: unknown[] = [];
	if ('categoryId' in b) sets.push('category_id = ?'), args.push(category(db, b.categoryId));
	if ('ask' in b) sets.push('ask = ?'), args.push(b.ask ? 1 : 0);
	if ('note' in b) sets.push('note = ?'), args.push(String(b.note ?? '').trim().slice(0, 300) || null);
	if ('card' in b) {
		if (b.card !== null && !(typeof b.card === 'string' && /^\d{4}$/.test(b.card))) throw new InputError('Карта — последние 4 цифры');
		sets.push('card = ?'), args.push(b.card);
	}
	if (sets.length) db.prepare(`update merchant_rules set ${sets.join(', ')} where id = ?`).run(...args, b.id);
}

/** Several rules to one category at once */
export function recategorize(db: Database.Database, v: unknown, categoryId: unknown) {
	const list = ids(v);
	const cat = category(db, categoryId);
	const put = db.prepare('update merchant_rules set category_id = ? where id = ?');
	db.transaction(() => list.forEach((id) => put.run(cat, id)))();
}

/** Rules forgotten: their merchants are asked about again */
export function deleteRules(db: Database.Database, v: unknown) {
	const list = ids(v);
	if (list.length) db.prepare(`delete from merchant_rules where id in (${list.map(() => '?').join(',')})`).run(...list);
}

/** The screen «Правила»: the rules and the categories to pick from */
export const rulesScreen = (db: Database.Database) => ({ rules: listRules(db), categories: listCategories(db) });
export type RulesScreen = ReturnType<typeof rulesScreen>;
