import { error, json } from '@sveltejs/kit';
import { getSqlite } from '#lib/server/db.js';
import { InputError, listAccounts, listPeople, saveAccount, savePerson } from '#lib/server/budget.js';

/** GET — the people and all their accounts, archived too */
export function GET() {
	const db = getSqlite();
	return json({ people: listPeople(db), accounts: listAccounts(db, true) });
}

/** POST { action: person | account, … } */
export async function POST({ request }) {
	const b = await request.json().catch(() => null);
	if (!b || typeof b.action !== 'string') error(400, 'expected { action, … }');
	const db = getSqlite();
	try {
		if (b.action === 'person') savePerson(db, b.id, b);
		else if (b.action === 'account') saveAccount(db, b);
		else error(400, 'unknown action');
		return json({ people: listPeople(db), accounts: listAccounts(db, true) });
	} catch (e) {
		if (e instanceof InputError) error(400, e.message);
		throw e;
	}
}
