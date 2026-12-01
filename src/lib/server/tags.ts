import type Database from 'better-sqlite3';
import { cleanTag, type Tag } from '../tags.js';
import { InputError } from './budget.js';

/** Tags on the server: one list for the whole family, and which things carry which. */
export type TagKind = 'plan' | 'goal' | 'cat';

export const listTags = (db: Database.Database) => db.prepare('select id, name from tags order by name collate nocase').all() as Tag[];

/** thing → its tags, for every thing of a kind */
export function tagsOf(db: Database.Database, kind: TagKind): Map<number, number[]> {
	const out = new Map<number, number[]>();
	for (const r of db.prepare('select tag_id as tagId, ref_id as refId from tag_links where kind = ? order by tag_id').all(kind) as { tagId: number; refId: number }[]) out.set(r.refId, [...(out.get(r.refId) ?? []), r.tagId]);
	return out;
}

/** The tag of a name: the one that is there (whatever its case), or a new one */
export function tagId(db: Database.Database, name: string): number {
	const have = listTags(db).find((t) => t.name.toLowerCase() === name.toLowerCase());
	return have ? have.id : Number(db.prepare('insert into tags (name) values (?)').run(name).lastInsertRowid);
}

/** The thing carries exactly these tags from now on; unknown ones are made. A tag nothing carries any more goes. */
export function setTags(db: Database.Database, kind: TagKind, refId: number, names: unknown) {
	if (!Array.isArray(names)) throw new InputError('Теги — список слов');
	const clean = names.map(cleanTag);
	if (clean.some((x) => x === null)) throw new InputError('Тег — одно слово до 30 знаков: буквы, цифры, «_», «-»');
	db.transaction(() => {
		db.prepare('delete from tag_links where kind = ? and ref_id = ?').run(kind, refId);
		const add = db.prepare('insert or ignore into tag_links (tag_id, kind, ref_id) values (?, ?, ?)');
		for (const n of clean as string[]) add.run(tagId(db, n), kind, refId);
		db.prepare('delete from tags where id not in (select tag_id from tag_links) and id not in (select tag_id from category_tag_months)').run();
	})();
}

export function dropTags(db: Database.Database, kind: TagKind, refId: number) {
	db.prepare('delete from tag_links where kind = ? and ref_id = ?').run(kind, refId);
	db.prepare('delete from tags where id not in (select tag_id from tag_links) and id not in (select tag_id from category_tag_months)').run();
}
