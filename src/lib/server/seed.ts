import type Database from 'better-sqlite3';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { listPeople } from './budget.js';
import { applyImport, dropCopies, parseWorkbook, type ImportStats } from './importSheet.js';
import { readXlsx, type XSheet } from '../import/xlsx.js';

/**
 * A one-off carry-over done by the developer at the owner's request (see seed/README.md): the app sits behind the
 * owner's lock, so data the owner asks to be entered for him comes with a deploy and is read once at start. The same
 * code as «Перенос из таблицы»; a month that already has numbers is left alone, so a second start changes nothing.
 */
export interface SeedConf {
	file: string;
	/** the sheets to carry over, by name; «*» — every month's sheet */
	sheets: string[] | '*';
	/** parts of the name of the person the sheets' main block belongs to; without a match — the first person */
	mainNameHints?: string[];
	withFuture?: boolean;
	withTrips?: boolean;
}

export const seedDir = resolve(process.env.SEED_DIR ?? 'seed');

export function applySeed(db: Database.Database, sheets: XSheet[], conf: SeedConf): ImportStats {
	const parsed = parseWorkbook(sheets);
	if (conf.sheets !== '*') {
		const want = new Set(conf.sheets);
		parsed.months = parsed.months.filter((m) => want.has(m.sheet));
	}
	if (!conf.withFuture) parsed.future = [];
	if (!conf.withTrips) parsed.trips = [];
	dropCopies(parsed.months);
	const people = listPeople(db);
	const hints = (conf.mainNameHints ?? []).map((h) => h.toLowerCase());
	const main = people.find((p) => hints.some((h) => p.name.toLowerCase().includes(h))) ?? people[0];
	const second = people.find((p) => p.id !== main.id)!;
	return applyImport(db, parsed, main.id, second.id);
}

/** Reads the seed when there is one; never stops the app — a problem is a line in the log */
export function runSeed(db: Database.Database, dir = seedDir): ImportStats | null {
	const confFile = join(dir, 'seed.json');
	if (!existsSync(confFile)) return null;
	try {
		const conf = JSON.parse(readFileSync(confFile, 'utf8')) as SeedConf;
		const stats = applySeed(db, readXlsx(new Uint8Array(readFileSync(join(dir, conf.file)))), conf);
		// counts only: the log is not a place for the family's numbers
		console.log(`seed: sheets ${conf.sheets === '*' ? 'all' : conf.sheets.length} → months ${stats.months}, categories ${stats.categories}, cells ${stats.cells}, lines ${stats.lines}, goals ${stats.goals}, trips ${stats.trips}, kept ${stats.kept}, copies ${stats.copies}`);
		return stats;
	} catch (e) {
		console.error(`seed: failed — ${(e as Error).message}`);
		return null;
	}
}
