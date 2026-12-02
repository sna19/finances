import { error, json } from '@sveltejs/kit';
import { getSqlite } from '#lib/server/db.js';
import { InputError } from '#lib/server/budget.js';
import { copyPlan, getFrame, markShared, saveCategory, mergeCategories, orderCategories, removeCategories, seedCategories, splitPlan, setCell, setSplit, setTagCell } from '#lib/server/frame.js';

/** GET ?m=YYYY-MM — the month's frame: categories, plans and facts, incomes */
export function GET({ url }) {
	try {
		return json(getFrame(getSqlite(), url.searchParams.get('m') ?? ''));
	} catch (e) {
		if (e instanceof InputError) error(400, e.message);
		throw e;
	}
}

/** POST { action: cell (personId, categoryId) | copyPlan | category | merge (id, into) | order (ids) | remove (ids) | seed, month, … } — answers with the month's frame again */
export async function POST({ request }) {
	const b = await request.json().catch(() => null);
	if (!b || typeof b.action !== 'string') error(400, 'expected { action, … }');
	const db = getSqlite();
	try {
		if (b.action === 'cell') return json({ cell: setCell(db, b), categoryId: b.categoryId });
		if (b.action === 'tagcell') return setTagCell(db, b), json(getFrame(db, b.month));
		if (b.action === 'copyPlan') copyPlan(db, b.month, Number.isInteger(b.personId) ? b.personId : undefined, b.from, b.replace === true);
		else if (b.action === 'category') saveCategory(db, b);
		else if (b.action === 'seed') seedCategories(db, b.lang);
		else if (b.action === 'merge') mergeCategories(db, b.id, b.into);
		else if (b.action === 'order') orderCategories(db, b.ids);
		else if (b.action === 'half') splitPlan(db, b.categoryId, b.month);
		else if (b.action === 'mark') markShared(db, b.ids, b.shared);
		else if (b.action === 'remove') removeCategories(db, b.ids);
		else if (b.action === 'split') setSplit(db, b.split);
		else error(400, 'unknown action');
		return json(getFrame(db, b.month));
	} catch (e) {
		if (e instanceof InputError) error(400, e.message);
		throw e;
	}
}
