import { error, json } from '@sveltejs/kit';
import { getSqlite } from '#lib/server/db.js';
import { getMonth, InputError, openMonth } from '#lib/server/budget.js';
import { cardBills } from '#lib/server/statements.js';

/** the month as the balance shows it, with what the cards' statements charge */
const full = (m: string) => ({ ...getMonth(getSqlite(), m), bills: cardBills(getSqlite(), m) });

/** GET ?m=YYYY-MM — the month's lines with the people and accounts, and the cards' bills of its statements */
export function GET({ url }) {
	try {
		return json(full(url.searchParams.get('m') ?? ''));
	} catch (e) {
		if (e instanceof InputError) error(400, e.message);
		throw e;
	}
}

/** POST { month } — start the month from the previous one and the accounts */
export async function POST({ request }) {
	const b = await request.json().catch(() => null);
	try {
		openMonth(getSqlite(), b?.month);
		return json(full(b.month));
	} catch (e) {
		if (e instanceof InputError) error(400, e.message);
		throw e;
	}
}
