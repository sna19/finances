import { error, json } from '@sveltejs/kit';
import { getSqlite } from '#lib/server/db.js';
import { getMonth, InputError, openMonth } from '#lib/server/budget.js';
import { cardBills } from '#lib/server/statements.js';
import { monthPad, monthReserves, setMonthPad, setMonthReserves } from '#lib/server/months.js';

/** the month as the balance shows it, with what the cards' statements charge */
const full = (m: string) => ({ ...getMonth(getSqlite(), m), bills: cardBills(getSqlite(), m), pad: monthPad(getSqlite(), m) });

/** GET ?m=YYYY-MM — the month's lines with the people and accounts, and the cards' bills of its statements */
export function GET({ url }) {
	try {
		return json(full(url.searchParams.get('m') ?? ''));
	} catch (e) {
		if (e instanceof InputError) error(400, e.message);
		throw e;
	}
}

/** POST { month } — start the month from the previous one and the accounts; { month, action: 'pad', pad } — its notepad; { month, action: 'reserves', reserves } — the simulator's sums already on the common account */
export async function POST({ request }) {
	const b = await request.json().catch(() => null);
	try {
		if (b?.action === 'pad') return json({ pad: setMonthPad(getSqlite(), b.month, b.pad) });
		if (b?.action === 'reserves') return json({ reserves: setMonthReserves(getSqlite(), b.month, b.reserves) });
		openMonth(getSqlite(), b?.month);
		return json(full(b.month));
	} catch (e) {
		if (e instanceof InputError) error(400, e.message);
		throw e;
	}
}
