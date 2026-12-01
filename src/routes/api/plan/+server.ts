import { error, json } from '@sveltejs/kit';
import { getSqlite } from '#lib/server/db.js';
import { InputError } from '#lib/server/budget.js';
import { addItem, deleteItem, editItem, getPlan, orderItems, setGroupOrder, takeRepeating } from '#lib/server/plan.js';

/** GET ?m=YYYY-MM — the month's planned payments, the future expenses due in it, the repeating ones it can take */
export function GET({ url }) {
	try {
		return json(getPlan(getSqlite(), url.searchParams.get('m') ?? ''));
	} catch (e) {
		if (e instanceof InputError) error(400, e.message);
		throw e;
	}
}

/** POST { action: add | edit | delete | repeat | order (ids) | groups (keys), … } */
export async function POST({ request }) {
	const b = await request.json().catch(() => null);
	if (!b || typeof b.action !== 'string') error(400, 'expected { action, … }');
	const db = getSqlite();
	try {
		if (b.action === 'add') return json({ item: addItem(db, b) });
		if (b.action === 'repeat') return takeRepeating(db, b.month), json(getPlan(db, b.month));
		if (b.action === 'order') return orderItems(db, b.month, b.ids), json({ ok: true });
		if (b.action === 'groups') return setGroupOrder(db, b.keys), json({ ok: true });
		if (!Number.isInteger(b.id)) error(400, 'expected an integer id');
		if (b.action === 'edit') return json({ item: editItem(db, b.id, b) });
		if (b.action === 'delete') return deleteItem(db, b.id), json({ ok: true });
		error(400, 'unknown action');
	} catch (e) {
		if (e instanceof InputError) error(400, e.message);
		throw e;
	}
}
