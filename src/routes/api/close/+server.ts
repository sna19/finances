import { error, json } from '@sveltejs/kit';
import type Database from 'better-sqlite3';
import { getSqlite } from '#lib/server/db.js';
import { InputError } from '#lib/server/budget.js';
import { answer, closing, confirmLines, linkLine, setStep, skipLine, unconfirmLine } from '#lib/server/closing.js';
import { addOwn, answerProposal, changes, proposals } from '#lib/server/proposals.js';
import { isMonth } from '#lib/money.js';

const guard = (f: () => Response) => {
	try {
		return f();
	} catch (e) {
		if (e instanceof InputError) error(400, e.message);
		throw e;
	}
};

/** the closing as the wizard needs it: with the proposals for the next month */
const screen = (db: Database.Database, m: unknown) => {
	const c = closing(db, m);
	return { ...c, proposals: proposals(db, m, c) };
};

/**
 * GET ?m=YYYY-MM — where the month's closing stands: its cards, standing orders, what did not come and what is new,
 * the proposals for the next month. GET ?m=YYYY-MM&changes — what the month remembers of the one before it.
 */
export const GET = ({ url }) => guard(() => json(url.searchParams.has('changes') ? changes(getSqlite(), url.searchParams.get('m')) : screen(getSqlite(), url.searchParams.get('m'))));

/**
 * POST { month, action: step (step) | link (id, categoryId | noLink) | confirm (ids?, amounts?) | unconfirm (id) |
 * skip (id, on) | answer (kind: expected | missing | line | fresh, id, value) | propose (kind, key, value: yes | no |
 * null) | own (text) } — answers with the closing again.
 */
export async function POST({ request }) {
	const b = await request.json().catch(() => null);
	if (!b || typeof b.action !== 'string' || !isMonth(b.month)) error(400, 'expected { action, month, … }');
	const db = getSqlite();
	const m = b.month as string;
	return guard(() => {
		if (b.action === 'step') setStep(db, m, b.step);
		else if (b.action === 'link') linkLine(db, m, b);
		else if (b.action === 'confirm') confirmLines(db, m, b.ids, b.amounts);
		else if (b.action === 'unconfirm') unconfirmLine(db, m, b.id);
		else if (b.action === 'skip') skipLine(db, m, b.id, b.on);
		else if (b.action === 'answer') answer(db, m, b);
		else if (b.action === 'propose') answerProposal(db, m, b);
		else if (b.action === 'own') addOwn(db, m, b.text);
		else error(400, 'unknown action');
		return json(screen(db, m));
	});
}
