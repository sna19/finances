import { json } from '@sveltejs/kit';
import { getSqlite } from '#lib/server/db.js';
import { getReport } from '#lib/server/report.js';

/** GET — the categories' numbers of every month, for the report */
export function GET() {
	return json(getReport(getSqlite()));
}
