import type Database from 'better-sqlite3';
import { cleanViews, type SimView } from '../sim.js';

/** The simulator's searches kept under a name (lib/sim.ts): one list for the family, in the settings */
export function listViews(db: Database.Database): SimView[] {
	const r = db.prepare(`select value from settings where key = 'simViews'`).get() as { value: string } | undefined;
	try {
		return cleanViews(r ? JSON.parse(r.value) : []);
	} catch {
		return [];
	}
}
export function saveViews(db: Database.Database, views: unknown): SimView[] {
	const clean = cleanViews(views);
	db.prepare(`insert into settings (key, value) values ('simViews', ?) on conflict (key) do update set value = excluded.value`).run(JSON.stringify(clean));
	return clean;
}
