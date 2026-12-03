import type Database from 'better-sqlite3';
import { isMonth } from '../money.js';
import { isTemplate, templateKey, type Template } from '../template.js';
import { InputError } from './budget.js';

/** Named benchmarks on the server: made of a month's plan, renamed, removed. Their numbers are a month's numbers. */

export const listTemplates = (db: Database.Database): Template[] => db.prepare('select key, name from templates order by id').all() as Template[];

const nameOf = (v: unknown) => {
	const s = String(v ?? '').trim().slice(0, 60);
	if (!s) throw new InputError('Назовите бенчмарк');
	return s;
};
const known = (db: Database.Database, key: unknown): string => {
	if (typeof key !== 'string' || !isTemplate(key) || !db.prepare('select 1 from templates where key = ?').get(key)) throw new InputError('Бенчмарк не найден');
	return key;
};

/** A benchmark made of a month's plan — of a real month or of another benchmark; with no source it starts empty */
export function saveTemplate(db: Database.Database, name: unknown, from?: unknown): string {
	const n = nameOf(name);
	let key = '';
	db.transaction(() => {
		const id = Number(db.prepare(`insert into templates (key, name) values ('', ?)`).run(n).lastInsertRowid);
		key = templateKey(id);
		db.prepare('update templates set key = ? where id = ?').run(key, id);
		if (!isMonth(from)) return;
		db.prepare('insert into category_months (category_id, person_id, month, plan_expr, plan, off) select category_id, person_id, ?, plan_expr, plan, off from category_months where month = ? and plan is not null').run(key, from);
		db.prepare('insert into category_tag_months (category_id, person_id, month, tag_id, plan_expr, plan) select category_id, person_id, ?, tag_id, plan_expr, plan from category_tag_months where month = ? and plan is not null').run(key, from);
	})();
	return key;
}
export function renameTemplate(db: Database.Database, key: unknown, name: unknown) {
	db.prepare('update templates set name = ? where key = ?').run(nameOf(name), known(db, key));
}
export function deleteTemplate(db: Database.Database, key: unknown) {
	const k = known(db, key);
	db.transaction(() => {
		db.prepare('delete from category_months where month = ?').run(k);
		db.prepare('delete from category_tag_months where month = ?').run(k);
		db.prepare('delete from comments where key like ?').run(`cell:%:%:${k}:%`);
		db.prepare('delete from month_states where month = ?').run(k);
		db.prepare('delete from templates where key = ?').run(k);
	})();
}
