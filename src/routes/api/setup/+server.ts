import { error, json } from '@sveltejs/kit';
import { getSqlite } from '#lib/server/db.js';
import { getPeriod, InputError, listAccounts, listPeople, saveAccount, savePerson, setPeriod } from '#lib/server/budget.js';

/** GET — the people and all their accounts, archived too */
export function GET() {
	const db = getSqlite();
	return json({ people: listPeople(db), accounts: listAccounts(db, true), period: getPeriod(db) });
}

/** POST { action: person | account | period (day, naming), … } */
export async function POST({ request }) {
	const b = await request.json().catch(() => null);
	if (!b || typeof b.action !== 'string') error(400, 'expected { action, … }');
	const db = getSqlite();
	try {
		if (b.action === 'person') savePerson(db, b.id, b);
		else if (b.action === 'account') saveAccount(db, b);
		else if (b.action === 'period') setPeriod(db, { day: b.day, naming: b.naming });
		else error(400, 'unknown action');
		return json({ people: listPeople(db), accounts: listAccounts(db, true), period: getPeriod(db) });
	} catch (e) {
		if (e instanceof InputError) error(400, e.message);
		throw e;
	}
}
