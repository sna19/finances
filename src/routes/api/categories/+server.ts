import { error, json } from '@sveltejs/kit';
import { getSqlite } from '#lib/server/db.js';
import { InputError } from '#lib/server/budget.js';
import { listCategories, saveCategory } from '#lib/server/frame.js';

/**
 * POST { name, parentId } — a new category, made where one is being picked (the owner: «лучше всего не переходя
 * добавить нужную категорию под группой»): answers with its id and all the categories.
 */
export async function POST({ request }) {
	const b = await request.json().catch(() => null);
	if (!b || typeof b.name !== 'string') error(400, 'expected { name, parentId }');
	const db = getSqlite();
	try {
		const id = saveCategory(db, { name: b.name, parentId: b.parentId ?? null });
		return json({ id, categories: listCategories(db) });
	} catch (e) {
		if (e instanceof InputError) error(400, e.message);
		throw e;
	}
}
