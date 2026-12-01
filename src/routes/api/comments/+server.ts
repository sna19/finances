import { error, json } from '@sveltejs/kit';
import { getSqlite } from '#lib/server/db.js';
import { InputError } from '#lib/server/budget.js';
import { listComments, setComment } from '#lib/server/comments.js';

/** GET — every comment on a number, by the number's key */
export const GET = () => json(listComments(getSqlite()));

/** POST { key, text } — the comment of a number; an empty text removes it */
export async function POST({ request }) {
	const b = await request.json().catch(() => null);
	try {
		return json({ key: b?.key, text: setComment(getSqlite(), b?.key, b?.text) });
	} catch (e) {
		if (e instanceof InputError) error(400, e.message);
		throw e;
	}
}
