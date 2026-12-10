import { error, json } from '@sveltejs/kit';
import { getSqlite } from '#lib/server/db.js';
import { listViews, saveViews } from '#lib/server/simViews.js';

/** GET — the simulator's searches kept under a name */
export const GET = () => json(listViews(getSqlite()));

/** POST { views } — the whole list as it is to be kept: added, renamed, replaced, removed, reordered */
export async function POST({ request }) {
	const b = await request.json().catch(() => null);
	if (!b || !Array.isArray(b.views)) error(400, 'expected { views: [...] }');
	return json(saveViews(getSqlite(), b.views));
}
