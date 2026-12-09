import { json } from '@sveltejs/kit';
import { getSqlite } from '#lib/server/db.js';
import { billGaps } from '#lib/server/statements.js';

/** GET ?m=YYYY-MM — each card's bill in the month's statements, and why the month's records of it differ */
export function GET({ url }) {
	return json(billGaps(getSqlite(), url.searchParams.get('m') ?? ''));
}
