import { error, json } from '@sveltejs/kit';
import { getSqlite } from '#lib/server/db.js';
import { addLine, deleteLine, editLine, getMonth, InputError } from '#lib/server/budget.js';
import { cardBills, takeBills } from '#lib/server/statements.js';

/** POST { action: add | edit | delete | bills (month, accountId?) — the cards' lines take the statements' bills } */
export async function POST({ request }) {
	const b = await request.json().catch(() => null);
	if (!b || typeof b.action !== 'string') error(400, 'expected { action, … }');
	const db = getSqlite();
	try {
		if (b.action === 'add') return json({ line: addLine(db, b) });
		if (b.action === 'bills') {
			const n = takeBills(db, b.month, Number.isInteger(b.accountId) ? b.accountId : undefined);
			return json({ n, ...getMonth(db, b.month), bills: cardBills(db, b.month) });
		}
		if (!Number.isInteger(b.id)) error(400, 'expected an integer id');
		if (b.action === 'edit') return json({ line: editLine(db, b.id, b) });
		if (b.action === 'delete') return deleteLine(db, b.id), json({ ok: true });
		error(400, 'unknown action');
	} catch (e) {
		if (e instanceof InputError) error(400, e.message);
		throw e;
	}
}
