import { error, json } from '@sveltejs/kit';
import { getSqlite } from '#lib/server/db.js';
import { InputError } from '#lib/server/budget.js';
import { deleteExpense, moveExpenses, saveExpense } from '#lib/server/expenses.js';
import { approvePlan, closeMonth, guardMonth, reopenMonth, setMonthNote, unapprovePlan } from '#lib/server/months.js';
import { deleteTemplate, renameTemplate, saveTemplate } from '#lib/server/templates.js';
import { copyPlan, getFrame, monthCells, markShared, saveCategory, mergeCategories, orderCategories, removeCategories, seedCategories, splitPlan, setCell, setSplit, setTagCell } from '#lib/server/frame.js';

/** GET ?m=YYYY-MM — the month's frame: categories, plans and facts, incomes */
export function GET({ url }) {
	try {
		return json(getFrame(getSqlite(), url.searchParams.get('m') ?? ''));
	} catch (e) {
		if (e instanceof InputError) error(400, e.message);
		throw e;
	}
}

/**
 * POST { action: cell (personId, categoryId) | copyPlan | category | merge (id, into) | order (ids) | remove (ids) | seed |
 * approve | unapprove | close (note) | reopen | note | expense (id?, categoryId, personId, amountExpr, date, note, cash) |
 * expenseDelete (id) | expenseMove (ids, categoryId) | tplSave (name, from — answers with the new benchmark's frame) | tplRename (key, name) |
 * tplDelete (key), month, … } — answers with the month's frame again
 */
export async function POST({ request }) {
	const b = await request.json().catch(() => null);
	if (!b || typeof b.action !== 'string') error(400, 'expected { action, … }');
	const db = getSqlite();
	try {
		guardMonth(db, b);
		// the cell as the month counts it: with what the deals in parts expect in it
		if (b.action === 'cell') return setCell(db, b), json({ cell: monthCells(db, b.month).find((c) => c.categoryId === b.categoryId && c.personId === b.personId) ?? null, categoryId: b.categoryId });
		if (b.action === 'tagcell') return setTagCell(db, b), json(getFrame(db, b.month));
		if (b.action === 'copyPlan') copyPlan(db, b.month, Number.isInteger(b.personId) ? b.personId : undefined, b.from, b.replace === true);
		else if (b.action === 'category') saveCategory(db, b);
		else if (b.action === 'seed') seedCategories(db, b.lang);
		else if (b.action === 'merge') mergeCategories(db, b.id, b.into);
		else if (b.action === 'order') orderCategories(db, b.ids);
		else if (b.action === 'half') splitPlan(db, b.categoryId, b.month);
		else if (b.action === 'mark') markShared(db, b.ids, b.shared);
		else if (b.action === 'remove') removeCategories(db, b.ids);
		else if (b.action === 'split') setSplit(db, b.split);
		else if (b.action === 'tplSave') return json(getFrame(db, saveTemplate(db, b.name, b.from)));
		else if (b.action === 'tplRename') renameTemplate(db, b.key, b.name);
		else if (b.action === 'tplDelete') deleteTemplate(db, b.key);
		else if (b.action === 'approve') approvePlan(db, b.month);
		else if (b.action === 'unapprove') unapprovePlan(db, b.month);
		else if (b.action === 'close') closeMonth(db, b.month, b.note);
		else if (b.action === 'reopen') reopenMonth(db, b.month);
		else if (b.action === 'note') setMonthNote(db, b.month, b.note);
		else if (b.action === 'expense') saveExpense(db, b);
		else if (b.action === 'expenseDelete') deleteExpense(db, b.id);
		else if (b.action === 'expenseMove') moveExpenses(db, b.ids, b.categoryId);
		else error(400, 'unknown action');
		return json(getFrame(db, b.month));
	} catch (e) {
		if (e instanceof InputError) error(400, e.message);
		throw e;
	}
}
