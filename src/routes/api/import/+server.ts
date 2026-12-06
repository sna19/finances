import { error, json } from '@sveltejs/kit';
import { getSqlite } from '#lib/server/db.js';
import { InputError } from '#lib/server/budget.js';
import { applyImport, dropCopies, parseWorkbook, sigCats, sigLines, type ParsedPart } from '#lib/server/importSheet.js';
import { readXlsx } from '#lib/import/xlsx.js';

/** a short mark of a text: two months with the same mark carry the same numbers (a sheet copied and not filled) */
function mark(s: string): string {
	let h = 5381;
	for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
	return s ? (h >>> 0).toString(36) : '';
}
const brief = (p: ParsedPart | null) =>
	p && {
		categories: p.cats.length,
		plan: p.cats.reduce((s, c) => s + (c.plan ?? 0), 0),
		fact: p.cats.reduce((s, c) => s + (c.fact ?? 0), 0),
		lines: p.lines.length,
		transfers: p.lines.filter((l) => l.transfer).length,
		sigCats: mark(sigCats(p)),
		sigLines: mark(sigLines(p))
	};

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
	const months = parsed.months.map((m) => ({ month: m.month, sheet: m.sheet, format: m.format, main: brief(m.main), second: brief(m.second), warnings: [...m.warnings] }));
	if (url.searchParams.get('mode') !== 'apply') return json({ months, skipped: parsed.skipped, future: parsed.future.length, trips: parsed.trips.length });
	try {
		// only the sheets asked for; a copied month is judged among them — a month taken alone is taken whole
		const want = url.searchParams.get('sheets');
		if (want !== null) {
			const set = new Set(want.split('|'));
			parsed.months = parsed.months.filter((m) => set.has(m.sheet));
		}
		if (url.searchParams.get('future') === '0') parsed.future = [];
		dropCopies(parsed.months);
		const stats = applyImport(getSqlite(), parsed, Number(url.searchParams.get('main')), Number(url.searchParams.get('second')));
		return json({ months, skipped: parsed.skipped, future: parsed.future.length, trips: parsed.trips.length, stats });
	} catch (e) {
		if (e instanceof InputError) error(400, e.message);
		throw e;
	}
}
