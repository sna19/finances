import { error, json } from '@sveltejs/kit';
import { getSqlite } from '#lib/server/db.js';
import { InputError } from '#lib/server/budget.js';
import { deleteRules, rulesScreen as screen, recategorize, saveRule } from '#lib/server/rules.js';

/** GET — the rules «merchant → category» and the categories to pick from */
export const GET = () => json(screen(getSqlite()));

/** POST { action: save (id, categoryId?, ask?, note?, card?) | category (ids, categoryId) | delete (ids) } — answers with the screen */
export async function POST({ request }) {
	const b = await request.json().catch(() => null);
	if (!b || typeof b.action !== 'string') error(400, 'expected { action, … }');
	const db = getSqlite();
	try {
		if (b.action === 'save') saveRule(db, b);
		else if (b.action === 'category') recategorize(db, b.ids, b.categoryId);
		else if (b.action === 'delete') deleteRules(db, b.ids);
		else error(400, 'unknown action');
		return json(screen(db));
	} catch (e) {
		if (e instanceof InputError) error(400, e.message);
		throw e;
	}
}
