import { error, json } from '@sveltejs/kit';
import { getSqlite } from '#lib/server/db.js';
import { InputError } from '#lib/server/budget.js';
import { addFile, decide, decideMany, remap, removeFile, saveFormat, screen, setCard, setRow, undo, write } from '#lib/server/statements.js';

const guard = async <T>(f: () => T | Promise<T>) => {
	try {
		return await f();
	} catch (e) {
		if (e instanceof InputError) error(400, e.message);
		throw e;
	}
};

/** GET ?m=YYYY-MM — the month's statements: the files, the cards, every line in its part of the preview */
export const GET = ({ url }) => guard(() => json(screen(getSqlite(), url.searchParams.get('m'))));

/**
 * POST ?m=YYYY-MM&file=<name>, the body — the .xlsx itself: the file is read into the month's import and forgotten.
 * POST { action: card (card, accountId | name, personId, joint) | decide (key, card?, categoryId, always, ask, note) |
 * decideMany (items: { key, ids, ask }[], categoryId | skip) |
 * row (id, categoryId?, decision?, month?, futures?, rate?) | remap (id, categoryId, always, ask, note — a written line) | format (signature, format, name) | remove (file) | write |
 * undo (keepRules), month } — answers with the screen again.
 */
export async function POST({ request, url }) {
	const db = getSqlite();
	const type = request.headers.get('content-type') ?? '';
	if (!type.includes('json')) {
		const data = new Uint8Array(await request.arrayBuffer());
		if (!data.length || data.length > 10_000_000) error(400, 'Нужен файл выписки .xlsx до 10 МБ');
		const month = url.searchParams.get('m');
		const name = (url.searchParams.get('file') ?? 'statement.xlsx').slice(0, 120);
		return guard(async () => {
			const file = await addFile(db, month, name, data);
			return json({ file, screen: screen(db, month) });
		});
	}
	const b = await request.json().catch(() => null);
	if (!b || typeof b.action !== 'string') error(400, 'expected { action, … }');
	return guard(() => {
		let done: unknown = null;
		if (b.action === 'card') setCard(db, b);
		else if (b.action === 'decide') decide(db, b.month, b);
		else if (b.action === 'decideMany') decideMany(db, b.month, b);
		else if (b.action === 'row') setRow(db, b.month, b);
		else if (b.action === 'remap') done = { moved: remap(db, b.month, b) };
		else if (b.action === 'format') saveFormat(db, b);
		else if (b.action === 'remove') removeFile(db, b.month, String(b.file ?? ''));
		else if (b.action === 'write') done = write(db, b.month);
		else if (b.action === 'undo') undo(db, b.month, b.keepRules !== false);
		else error(400, 'unknown action');
		return json({ done, screen: screen(db, b.month) });
	});
}
