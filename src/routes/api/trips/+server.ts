import { error, json } from '@sveltejs/kit';
import { getSqlite } from '#lib/server/db.js';
import { InputError } from '#lib/server/budget.js';
import { deleteTrip, getTrip, listTrips, saveArticle, saveTrip, setFact } from '#lib/server/trips.js';

/** GET — every trip with its totals; ?id= — one trip with its articles and what was paid */
export function GET({ url }) {
	const id = url.searchParams.get('id');
	try {
		return json(id ? getTrip(getSqlite(), Number(id)) : listTrips(getSqlite()));
	} catch (e) {
		if (e instanceof InputError) error(404, e.message);
		throw e;
	}
}

/** POST { action: trip | delete | article | fact, … } — answers with the trip again (or the list after a delete) */
export async function POST({ request }) {
	const b = await request.json().catch(() => null);
	if (!b || typeof b.action !== 'string') error(400, 'expected { action, … }');
	const db = getSqlite();
	try {
		if (b.action === 'trip') return json(getTrip(db, saveTrip(db, b)));
		if (b.action === 'delete') return deleteTrip(db, b.id), json(listTrips(db));
		if (b.action === 'article') saveArticle(db, b);
		else if (b.action === 'fact') setFact(db, b);
		else error(400, 'unknown action');
		return json(getTrip(db, Number(b.tripId)));
	} catch (e) {
		if (e instanceof InputError) error(400, e.message);
		throw e;
	}
}
