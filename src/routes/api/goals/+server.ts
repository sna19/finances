import { error, json } from '@sveltejs/kit';
import { getSqlite } from '#lib/server/db.js';
import { InputError } from '#lib/server/budget.js';
import { closeDeal } from '#lib/server/expenses.js';
import { contributeMonth, deleteGoal, getGoals, orderGoals, payGoal, saveGoal } from '#lib/server/goals.js';

/** GET — the people and their open future expenses */
export function GET() {
	return json(getGoals(getSqlite()));
}

/** POST { action: save | pay | delete | contribute | order, … } — answers with the list again */
export async function POST({ request }) {
	const b = await request.json().catch(() => null);
	if (!b || typeof b.action !== 'string') error(400, 'expected { action, … }');
	const db = getSqlite();
	try {
		if (b.action === 'save') saveGoal(db, b);
		else if (b.action === 'pay') payGoal(db, b.id, b.now);
		else if (b.action === 'delete') deleteGoal(db, b.id);
		else if (b.action === 'order') orderGoals(db, b.ids);
		else if (b.action === 'dealClose') closeDeal(db, b.ids);
		else if (b.action === 'contribute') contributeMonth(db, b.now, Number.isInteger(b.personId) ? b.personId : undefined);
		else error(400, 'unknown action');
		return json(getGoals(db));
	} catch (e) {
		if (e instanceof InputError) error(400, e.message);
		throw e;
	}
}
