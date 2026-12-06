import { describe, expect, it } from 'vitest';
import type Database from 'better-sqlite3';
import { openDb } from './db.js';
import { listPeople, setPeriod } from './budget.js';
import { monthCells, saveCategory, setCell } from './frame.js';
import { saveEntry, setDone } from './diary.js';
import { answer } from './closing.js';
import { addOwn, answerProposal, changes, proposals } from './proposals.js';

const M = '2026-11';
const N = '2026-12';

function setup() {
	const { sqlite: db } = openDb(':memory:');
	setPeriod(db, { day: 10, naming: 'start' });
	const [a] = listPeople(db);
	const c = { food: saveCategory(db, { name: 'Еда' }), subs: saveCategory(db, { name: 'Подписки' }), home: saveCategory(db, { name: 'Дом' }), gym: saveCategory(db, { name: 'Спорт' }) };
	return { db, a, c };
}
const cell = (db: Database.Database, cat: number, pid: number, month: string) =>
	db.prepare('select plan_expr as planExpr, plan from category_months where category_id = ? and person_id = ? and month = ?').get(cat, pid, month) as { planExpr: string | null; plan: number | null } | undefined;
const put = (db: Database.Database, cat: number, pid: number, month: string, plan: string, fact?: string) =>
	setCell(db, { month, categoryId: cat, personId: pid, planExpr: plan, ...(fact !== undefined ? { factExpr: fact } : {}) });

/** a statement's line written into its month (as `write` leaves it) */
function paid(db: Database.Database, month: string, key: string, amount: number, o: { cat: number; pid: number; kind?: string; part?: [number, number] }) {
	db.prepare('insert or ignore into imports (month, written_at) values (?, ?)').run(month, '2026-01-01');
	const imp = (db.prepare('select id from imports where month = ?').get(month) as { id: number }).id;
	const e = Number(db.prepare(`insert into expenses (month, date, category_id, person_id, amount, source, import_id) values (?, ?, ?, ?, ?, 'statement', ?)`).run(month, `${month}-15`, o.cat, o.pid, amount, imp).lastInsertRowid);
	db.prepare(
		`insert into import_rows (import_id, file, sheet, row, card, date, charged, merchant, key, amount, kind, part_n, part_of, fingerprint, expense_id) values (?, 'f', 's', 1, '1111', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
	).run(imp, `${month}-15`, `${month}-28`, key.toUpperCase(), key, amount, o.kind ?? 'regular', o.part?.[0] ?? null, o.part?.[1] ?? null, `${month}|${key}|${amount}|${Math.random()}`, e);
}
const find = (db: Database.Database, kind: string, month = M) => proposals(db, month).filter((p) => p.kind === kind);

describe('proposals for the next month', () => {
	it('planned and not paid: taken — the next month gets its plan from this one and the sum on top; taken back — as it was', () => {
		const { db, a, c } = setup();
		put(db, c.home, a.id, M, '500');
		put(db, c.food, a.id, M, '2000', '1800');
		const [p] = find(db, 'unpaid');
		expect(p).toMatchObject({ categoryId: c.home, personId: a.id, amount: 50000, status: 'wait' });
		answerProposal(db, M, { kind: 'unpaid', key: p.key, value: 'yes' });
		// December had no plan: November's came first, then the unpaid on top
		expect(cell(db, c.home, a.id, N)).toEqual({ planExpr: '500+500', plan: 100000 });
		expect(cell(db, c.food, a.id, N)).toMatchObject({ plan: 200000 });
		expect(find(db, 'unpaid')[0]).toMatchObject({ status: 'yes', result: { month: N, before: '500', after: '500+500' } });
		answerProposal(db, M, { kind: 'unpaid', key: p.key, value: null });
		expect(cell(db, c.home, a.id, N)).toEqual({ planExpr: '500', plan: 50000 });
		answerProposal(db, M, { kind: 'unpaid', key: p.key, value: 'no' });
		expect(find(db, 'unpaid')[0].status).toBe('no');
		expect(cell(db, c.home, a.id, N)).toEqual({ planExpr: '500', plan: 50000 });
	});

	it('a category over its plan three months running: the plan becomes the average spent', () => {
		const { db, a, c } = setup();
		put(db, c.food, a.id, '2026-09', '2000', '2600');
		put(db, c.food, a.id, '2026-10', '2000', '2500');
		put(db, c.food, a.id, M, '2000', '2700');
		put(db, c.subs, a.id, '2026-09', '100', '100');
		put(db, c.subs, a.id, '2026-10', '100', '300');
		put(db, c.subs, a.id, M, '100', '300');
		const t = find(db, 'trend');
		expect(t).toHaveLength(1);
		expect(t[0]).toMatchObject({ categoryId: c.food, amount: 260000, from: 200000, dir: 'up' });
		answerProposal(db, M, { kind: 'trend', key: t[0].key, value: 'yes' });
		expect(cell(db, c.food, a.id, N)).toEqual({ planExpr: '2600', plan: 260000 });
	});

	it('monthly payments: new, stopped, a sum changed, a deal in parts ended — each moves the plan its way', () => {
		const { db, a, c } = setup();
		const o = (cat: number) => ({ cat, pid: a.id });
		put(db, c.subs, a.id, M, '300');
		put(db, c.gym, a.id, M, '150');
		put(db, c.home, a.id, M, '400');
		// a streaming service: 30 for months, 35 now
		for (const m of ['2026-09', '2026-10']) paid(db, m, 'stream', 3000, o(c.subs));
		paid(db, M, 'stream', 3500, o(c.subs));
		// a gym gone since October; a cloud new for two months
		paid(db, '2026-08', 'gym', 15000, o(c.gym));
		paid(db, '2026-09', 'gym', 15000, o(c.gym));
		paid(db, '2026-10', 'cloud', 1000, o(c.subs));
		paid(db, M, 'cloud', 1000, o(c.subs));
		// a sofa's last payment
		paid(db, '2026-10', 'sofa', 10000, { ...o(c.home), part: [3, 4] });
		paid(db, M, 'sofa', 10000, { ...o(c.home), part: [4, 4] });
		const gym = proposals(db, M).find((p) => p.label === 'GYM');
		expect(gym).toBeUndefined(); // not answered «stopped» at the closing yet
		answer(db, M, { kind: 'missing', id: '1111|gym', value: 'stopped' });
		const all = proposals(db, M);
		expect(all.map((p) => [p.kind, p.label, p.amount, p.from ?? null])).toEqual([
			['unpaid', 'Дом', 40000, null],
			['unpaid', 'Подписки', 30000, null],
			['unpaid', 'Спорт', 15000, null],
			['fresh', 'CLOUD', 1000, null],
			['stopped', 'GYM', 15000, null],
			['changed', 'STREAM', 3500, 3000],
			['ends', 'SOFA', 10000, null]
		]);
		for (const p of all.filter((x) => x.kind !== 'unpaid')) answerProposal(db, M, { kind: p.kind, key: p.key, value: 'yes' });
		expect(cell(db, c.subs, a.id, N)).toEqual({ planExpr: '300+10+5', plan: 31500 });
		expect(cell(db, c.gym, a.id, N)).toEqual({ planExpr: '0', plan: 0 });
		expect(cell(db, c.home, a.id, N)).toEqual({ planExpr: '400-100', plan: 30000 });
	});

	it("the diary: the month's open tasks move to the next; one's own proposal is a task of the next month", () => {
		const { db } = setup();
		const task = saveEntry(db, { body: 'Проверить страховку', kind: 'check', subject: `month:${M}` });
		saveEntry(db, { body: 'Мысль', kind: 'note', subject: `month:${M}` });
		const done = saveEntry(db, { body: 'Сделано', kind: 'decide', subject: `month:${M}` });
		setDone(db, done, true);
		const [p] = find(db, 'task');
		expect(find(db, 'task')).toHaveLength(1);
		expect(p).toMatchObject({ entryId: task, label: 'Проверить страховку' });
		answerProposal(db, M, { kind: 'task', key: p.key, value: 'yes' });
		expect(db.prepare('select subject from diary_entries where id = ?').get(task)).toEqual({ subject: `month:${N}` });
		// still listed as taken, though the task is no longer the month's
		expect(find(db, 'task')[0]).toMatchObject({ status: 'yes' });
		answerProposal(db, M, { kind: 'task', key: p.key, value: null });
		expect(db.prepare('select subject from diary_entries where id = ?').get(task)).toEqual({ subject: `month:${M}` });

		addOwn(db, M, 'Позвонить в банк <срочно>');
		const own = find(db, 'own')[0];
		expect(own).toMatchObject({ status: 'yes', label: 'Позвонить в банк <срочно>' });
		expect(db.prepare('select kind, subject, body from diary_entries where id = ?').get(own.entryId)).toEqual({ kind: 'check', subject: `month:${N}`, body: 'Позвонить в банк &lt;срочно&gt;' });
		answerProposal(db, M, { kind: 'own', key: own.key, value: 'no' });
		expect(find(db, 'own')).toEqual([]);
		expect(db.prepare('select 1 from diary_entries where id = ?').get(own.entryId)).toBeUndefined();
	});

	it('what the next month remembers: the proposals taken and their fate, the categories off the plan', () => {
		const { db, a, c } = setup();
		put(db, c.home, a.id, M, '500');
		put(db, c.food, a.id, M, '2000', '2600');
		const p = find(db, 'unpaid')[0];
		answerProposal(db, M, { kind: 'unpaid', key: p.key, value: 'yes' });
		addOwn(db, M, 'Позвонить в банк');
		let ch = changes(db, N);
		expect(ch).toMatchObject({ month: M, over: [{ name: 'Еда', plan: 200000, fact: 260000 }] });
		expect(ch.taken.map((x) => [x.kind, x.fate])).toEqual([['unpaid', 'kept'], ['own', 'open']]);
		put(db, c.home, a.id, N, '700');
		setDone(db, ch.taken[1].entryId, true);
		ch = changes(db, N);
		expect(ch.taken.map((x) => x.fate)).toEqual(['changed', 'done']);
	});

	it("a deal in parts is a part of the plan, apart from the typed sum; it leaves the plan by itself when it ends", () => {
		const { db, a, c } = setup();
		const ins = db.prepare(`insert into expected_payments (month, category_id, person_id, card, key, merchant, amount, part_n, part_of, status) values (?, ?, ?, '1111', 'sofa', 'SOFA', 10000, ?, 4, ?)`);
		ins.run(M, c.home, a.id, 4, 'paid');
		ins.run(M, c.food, a.id, 2, 'closed');
		ins.run(N, c.gym, a.id, 3, 'open');
		put(db, c.home, a.id, M, '400');
		const cells = monthCells(db, M);
		expect(cells.find((x) => x.categoryId === c.home)).toMatchObject({ planExpr: '400', plan: 50000, expected: 10000 });
		expect(cells.find((x) => x.categoryId === c.food)).toBeUndefined();
		expect(monthCells(db, N).find((x) => x.categoryId === c.gym)).toMatchObject({ planExpr: null, plan: 10000, expected: 10000 });
		// its last payment came as expected: no proposal to take it out of the plan — the plan does it itself
		paid(db, M, 'sofa', 10000, { cat: c.home, pid: a.id, part: [4, 4] });
		expect(find(db, 'ends')).toEqual([]);
	});
});
