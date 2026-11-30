import { error, json } from '@sveltejs/kit';
import { getSqlite } from '#lib/server/db.js';
import { getMonth, InputError, openMonth } from '#lib/server/budget.js';

/** GET ?m=YYYY-MM — the month's lines with the people and accounts */
export function GET({ url }) {
	try {
		return json(getMonth(getSqlite(), url.searchParams.get('m') ?? ''));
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
		return json(getMonth(getSqlite(), b.month));
	} catch (e) {
		if (e instanceof InputError) error(400, e.message);
		throw e;
	}
}
