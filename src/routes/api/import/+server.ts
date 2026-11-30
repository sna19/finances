import { error, json } from '@sveltejs/kit';
import { getSqlite } from '#lib/server/db.js';
import { InputError } from '#lib/server/budget.js';
import { applyImport, parseWorkbook, type ParsedPart } from '#lib/server/importSheet.js';
import { readXlsx } from '#lib/server/xlsx.js';

const brief = (p: ParsedPart | null) =>
	p && { categories: p.cats.length, plan: p.cats.reduce((s, c) => s + (c.plan ?? 0), 0), fact: p.cats.reduce((s, c) => s + (c.fact ?? 0), 0), lines: p.lines.length };

/**
 * POST ?mode=preview | apply&main=<person>&second=<person>, the body — the .xlsx itself. The file is read and
 * forgotten: nothing of it is kept but what the import writes into the months.
 */
export async function POST({ request, url }) {
	const data = new Uint8Array(await request.arrayBuffer());
	if (!data.length || data.length > 20_000_000) error(400, 'Нужен файл .xlsx до 20 МБ');
	let parsed;
	try {
		parsed = parseWorkbook(readXlsx(data));
	} catch {
		error(400, 'Файл не читается как .xlsx');
	}
	const months = parsed.months.map((m) => ({ month: m.month, sheet: m.sheet, format: m.format, main: brief(m.main), second: brief(m.second), warnings: m.warnings }));
	if (url.searchParams.get('mode') !== 'apply') return json({ months, skipped: parsed.skipped, future: parsed.future.length });
	try {
		const stats = applyImport(getSqlite(), parsed, Number(url.searchParams.get('main')), Number(url.searchParams.get('second')));
		return json({ months, skipped: parsed.skipped, future: parsed.future.length, stats });
	} catch (e) {
		if (e instanceof InputError) error(400, e.message);
		throw e;
	}
}
