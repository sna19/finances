import type Database from 'better-sqlite3';
import { addMonths, isMonth, periodOf } from '../money.js';
import { monthReview, planOf, unpaidCell } from '../month.js';
import { richText } from '../rich.js';
import { planChange, type Changes, type Proposal, type ProposalKind, type ProposalResult, PROPOSAL_KINDS } from '../proposals.js';
import type { Closing } from '../closing.js';
import { getPeriod, InputError, listPeople } from './budget.js';
import { closing } from './closing.js';
import { archiveEntry, deleteEntry, saveEntry } from './diary.js';
import { copyPlan, listCategories, monthCells, setCell } from './frame.js';
import { assertOpen } from './months.js';

/**
 * The proposals for the next month on the server (6.12.2026, the spec «Предложения на следующий месяц»). They are
 * worked out from the month as it stands; only an answer is kept (`month_proposals`), and a proposal taken keeps what
 * it was and what it did — the next month shows it again in «Что изменилось».
 */

const NOW = `strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`;
/** a category off its plan: by a tenth of it at least, and 50 ₪ at least — three months running */
const OFF_SHARE = 0.1;
const OFF_MIN = 5000;

interface Stored {
	kind: ProposalKind;
	key: string;
	status: 'yes' | 'no';
	data: string;
	result: string | null;
}
const stored = (db: Database.Database, month: string) =>
	new Map((db.prepare('select kind, key, status, data, result from month_proposals where month = ?').all(month) as Stored[]).map((s) => [`${s.kind}|${s.key}`, s]));

const parse = <T>(s: string | null): T | null => {
	try {
		return s ? (JSON.parse(s) as T) : null;
	} catch {
		return null;
	}
};

/** What the month proposes, its answers on them */
export function proposals(db: Database.Database, month: unknown, c?: Closing): Proposal[] {
	if (!isMonth(month)) throw new InputError('month must be YYYY-MM');
	const cl = c ?? closing(db, month);
	const cats = listCategories(db);
	const catOf = (id: number) => cats.find((x) => x.id === id);
	const out: Proposal[] = [];
	const add = (p: Omit<Proposal, 'status'>) => out.push({ ...p, status: 'wait' });

	// planned and not paid: into the next month's plan
	for (const cell of monthCells(db, month))
		if (unpaidCell(cell)) add({ kind: 'unpaid', key: `${cell.categoryId}:${cell.personId}`, categoryId: cell.categoryId, personId: cell.personId, label: catOf(cell.categoryId)?.name ?? '—', amount: planOf(cell) });

	// a new monthly payment — unless the closing said it is not one; one that stopped
	for (const r of cl.fresh)
		if (cl.data.fresh?.[r.id] !== 'no') add({ kind: 'fresh', key: r.id, categoryId: r.categoryId, personId: r.personId, label: r.merchant, amount: r.amount });
	for (const r of cl.missing)
		if (cl.data.missing?.[r.id] === 'stopped') add({ kind: 'stopped', key: r.id, categoryId: r.categoryId, personId: r.personId, label: r.merchant, amount: r.amount });
	for (const b of cl.bank)
		if (b.skipped && cl.data.missing?.[`line:${b.id}`] === 'stopped' && b.categoryId !== null && b.amount)
			add({ kind: 'stopped', key: `line:${b.id}`, categoryId: b.categoryId, personId: b.personId, label: b.label, amount: b.amount });

	// a monthly payment whose sum changed: a card's (once a month, the months before too) and a bank's standing order
	const m1 = addMonths(month, -1);
	const m2 = addMonths(month, -2);
	const rows = db
		.prepare(
			`select coalesce(r.card, '') || '|' || r.key as id, r.merchant, r.kind, e.month, e.amount, e.category_id as categoryId, e.person_id as personId
			from import_rows r join expenses e on e.id = r.expense_id where r.part_of is null and e.month between ? and ? order by e.month, e.date`
		)
		.all(m2, month) as { id: string; merchant: string; kind: string; month: string; amount: number; categoryId: number; personId: number }[];
	const byId = new Map<string, typeof rows>();
	for (const r of rows) byId.set(r.id, [...(byId.get(r.id) ?? []), r]);
	for (const [id, rs] of byId) {
		const at = (m: string) => rs.filter((r) => r.month === m);
		const [now, before, older] = [at(month), at(m1), at(m2)];
		if (now.length !== 1 || before.length !== 1) continue;
		if (!(now[0].kind === 'standing' || older.length === 1)) continue;
		if (Math.abs(now[0].amount - before[0].amount) < 100) continue;
		add({ kind: 'changed', key: id, categoryId: now[0].categoryId, personId: now[0].personId, label: now[0].merchant, amount: now[0].amount, from: before[0].amount });
	}
	for (const b of cl.bank) {
		if (!b.expense || b.categoryId === null) continue;
		const prev = db.prepare(`select amount from lines where month = ? and person_id = ? and section = 'standing' and label = ? and amount is not null`).get(m1, b.personId, b.label) as { amount: number } | undefined;
		if (prev && Math.abs(prev.amount - b.expense.amount) >= 100)
			add({ kind: 'changed', key: `line:${b.id}`, categoryId: b.categoryId, personId: b.personId, label: b.label, amount: b.expense.amount, from: prev.amount });
	}

	// a deal in parts whose last payment came this month: its sum leaves the plan
	const ends = db
		.prepare(
			`select coalesce(r.card, '') || '|' || r.key || '|' || r.part_of as id, r.merchant, r.amount, e.category_id as categoryId, e.person_id as personId
			from import_rows r join expenses e on e.id = r.expense_id where e.month = ? and r.part_of > 1 and r.part_n = r.part_of
			-- a deal the statements were already waiting for leaves the plan by itself: its payments were the plan's part
			and not exists (select 1 from expected_payments x where x.key = r.key and coalesce(x.card, '') = coalesce(r.card, '') and x.part_of = r.part_of and x.month = e.month)`
		)
		.all(month) as { id: string; merchant: string; amount: number; categoryId: number; personId: number }[];
	for (const r of ends) add({ kind: 'ends', key: r.id, categoryId: r.categoryId, personId: r.personId, label: r.merchant, amount: r.amount });

	// a category off its plan three months running: the plan becomes what is spent on average
	const three = [month, m1, m2].map((m) => new Map(monthCells(db, m).map((x) => [`${x.categoryId}:${x.personId}`, x])));
	for (const [k, cell] of three[0]) {
		const cat = catOf(cell.categoryId);
		if (!cat || cat.isGroup || cat.every > 1) continue;
		const cs = three.map((m) => m.get(k));
		if (cs.some((x) => !x || x.off || !x.plan)) continue;
		const over = cs.every((x) => (x!.fact ?? 0) - x!.plan! >= Math.max(OFF_MIN, x!.plan! * OFF_SHARE));
		const under = cs.every((x) => x!.plan! - (x!.fact ?? 0) >= Math.max(OFF_MIN, x!.plan! * OFF_SHARE));
		if (!over && !under) continue;
		const avg = Math.round(cs.reduce((n, x) => n + (x!.fact ?? 0), 0) / 3 / 1000) * 1000;
		add({ kind: 'trend', key: k, categoryId: cell.categoryId, personId: cell.personId, label: cat.name, amount: avg, from: cell.plan!, dir: over ? 'up' : 'down' });
	}

	// the diary's open tasks of the month: about the month, or written in it about nothing in particular
	const { from, to } = periodOf(month, getPeriod(db));
	const tasks = db
		.prepare(
			`select id, body from diary_entries where parent_id is null and kind != 'note' and done_at is null and archived_at is null
			and (subject = ? or (subject is null and substr(created_at, 1, 10) between ? and ?)) order by id`
		)
		.all(`month:${month}`, from, to) as { id: number; body: string }[];
	for (const e of tasks) add({ kind: 'task', key: `entry:${e.id}`, categoryId: null, personId: null, label: richText(e.body).slice(0, 200), amount: 0, entryId: e.id });

	// the answers: a proposal taken stays as it was taken; one the month no longer makes is gone, unless taken
	const kept = stored(db, month);
	const seen = new Set<string>();
	const list: Proposal[] = out
		.filter((p) => !seen.has(`${p.kind}|${p.key}`) && seen.add(`${p.kind}|${p.key}`))
		.map((p) => {
			const s = kept.get(`${p.kind}|${p.key}`);
			if (!s) return p;
			const was = s.status === 'yes' ? parse<Proposal>(s.data) : null;
			return { ...(was ?? p), status: s.status, result: parse<ProposalResult>(s.result) };
		});
	for (const [k, s] of kept) if (s.status === 'yes' && !seen.has(k)) list.push({ ...parse<Proposal>(s.data)!, status: 'yes', result: parse<ProposalResult>(s.result) });
	const order = (p: Proposal) => PROPOSAL_KINDS.indexOf(p.kind);
	return list.sort((a, b) => order(a) - order(b) || a.label.localeCompare(b.label));
}

const cellExpr = (db: Database.Database, month: string, cat: number, pid: number) =>
	(db.prepare('select plan_expr as e from category_months where category_id = ? and person_id = ? and month = ?').get(cat, pid, month) as { e: string | null } | undefined)?.e ?? null;

/** «принять»: the next month's plan changes (it is made from this one first, if it has none), or the task moves */
function take(db: Database.Database, month: string, p: Proposal): ProposalResult {
	const next = addMonths(month, 1);
	if (p.kind === 'task') {
		const before = (db.prepare('select subject from diary_entries where id = ?').get(p.entryId) as { subject: string | null } | undefined)?.subject ?? null;
		saveEntry(db, { id: p.entryId, subject: `month:${next}` });
		return { month: next, before, after: `month:${next}` };
	}
	const change = planChange(p);
	if (!change || p.categoryId === null || p.personId === null) throw new InputError('Предложение нечего принять');
	assertOpen(db, next);
	if (!db.prepare('select 1 from category_months where month = ? and plan is not null').get(next)) copyPlan(db, next);
	const before = cellExpr(db, next, p.categoryId, p.personId);
	// the typed part: the deals' payments are not typed, they stay as they are
	const plan = (db.prepare('select plan from category_months where category_id = ? and person_id = ? and month = ?').get(p.categoryId, p.personId, next) as { plan: number | null } | undefined)?.plan ?? 0;
	let after: string;
	// the plan set is the whole of it: what the deals in parts expect next month is a part already there
	const waits = (db.prepare(`select coalesce(sum(amount), 0) as n from expected_payments where month = ? and category_id = ? and person_id = ? and status in ('open', 'paid')`).get(next, p.categoryId, p.personId) as { n: number }).n;
	if ('set' in change) after = String(Math.max(0, change.set - waits) / 100);
	else if (plan + change.add <= 0) after = '0';
	else if (before) after = `${before}${change.add < 0 ? '-' : '+'}${Math.abs(change.add) / 100}`;
	else after = String(change.add / 100);
	setCell(db, { month: next, categoryId: p.categoryId, personId: p.personId, planExpr: after });
	return { month: next, before, after };
}

/** a proposal taken back: the plan returns to what it was — if nobody has changed it since; the task to its subject */
function untake(db: Database.Database, p: Proposal) {
	const r = p.result;
	if (!r) return;
	if (p.kind === 'own') {
		// one's own proposal taken back: its task goes from the diary (archived first, as the diary wants it)
		if (p.entryId && db.prepare('select 1 from diary_entries where id = ?').get(p.entryId)) archiveEntry(db, p.entryId, true), deleteEntry(db, p.entryId);
		return;
	}
	if (p.kind === 'task') {
		const now = db.prepare('select subject from diary_entries where id = ?').get(p.entryId) as { subject: string | null } | undefined;
		if (now && now.subject === r.after) db.prepare('update diary_entries set subject = ?, subject_label = ? where id = ?').run(r.before, r.before?.startsWith('month:') ? r.before.slice(6) : null, p.entryId);
		return;
	}
	if (p.categoryId === null || p.personId === null) return;
	assertOpen(db, r.month);
	if (cellExpr(db, r.month, p.categoryId, p.personId) === r.after) setCell(db, { month: r.month, categoryId: p.categoryId, personId: p.personId, planExpr: r.before });
}

/** A proposal answered: taken («yes»), not wanted («no»), or not answered again (null) */
export function answerProposal(db: Database.Database, month: string, b: Record<string, unknown>) {
	assertOpen(db, month);
	const value = b.value;
	if (value !== 'yes' && value !== 'no' && value !== null) throw new InputError('yes | no');
	const p = proposals(db, month).find((x) => x.kind === b.kind && x.key === b.key);
	if (!p) throw new InputError('Предложение не найдено');
	if ((p.status === 'wait' ? null : p.status) === value) return;
	db.transaction(() => {
		if (p.status === 'yes') untake(db, p);
		if (value === null || (p.kind === 'own' && value === 'no')) {
			db.prepare('delete from month_proposals where month = ? and kind = ? and key = ?').run(month, p.kind, p.key);
			return;
		}
		const result = value === 'yes' ? take(db, month, p) : null;
		const { status: _s, result: _r, ...data } = p;
		db.prepare(
			`insert into month_proposals (month, kind, key, status, data, result, decided_at) values (?, ?, ?, ?, ?, ?, ${NOW})
			on conflict (month, kind, key) do update set status = excluded.status, data = excluded.data, result = excluded.result, decided_at = excluded.decided_at`
		).run(month, p.kind, p.key, value, JSON.stringify(data), result ? JSON.stringify(result) : null);
	})();
}

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** The owner's own proposal: a task in the next month's diary, kept among the month's proposals taken */
export function addOwn(db: Database.Database, month: string, text: unknown) {
	assertOpen(db, month);
	const words = String(text ?? '').trim().slice(0, 500);
	if (!words) throw new InputError('Напиши хоть слово');
	const next = addMonths(month, 1);
	db.transaction(() => {
		const id = saveEntry(db, { body: escape(words), kind: 'check', subject: `month:${next}` });
		const p: Omit<Proposal, 'status' | 'result'> = { kind: 'own', key: `entry:${id}`, categoryId: null, personId: null, label: words, amount: 0, entryId: id };
		db.prepare(`insert into month_proposals (month, kind, key, status, data, result, decided_at) values (?, 'own', ?, 'yes', ?, ?, ${NOW})`).run(
			month, p.key, JSON.stringify(p), JSON.stringify({ month: next, before: null, after: `month:${next}` })
		);
	})();
}

/** What the month remembers of the one before it, shown while it is planned */
export function changes(db: Database.Database, month: unknown): Changes {
	if (!isMonth(month)) throw new InputError('month must be YYYY-MM');
	const prev = addMonths(month, -1);
	const st = db.prepare('select approved_at as approvedAt from month_states where month = ?').get(prev) as { approvedAt: string | null } | undefined;
	const all = proposals(db, prev);
	const taken = all
		.filter((p) => p.status === 'yes')
		.map((p) => {
			let fate: 'kept' | 'changed' | 'done' | 'open' = 'kept';
			if (p.kind === 'task' || p.kind === 'own') fate = (db.prepare('select done_at as d from diary_entries where id = ?').get(p.entryId) as { d: string | null } | undefined)?.d ? 'done' : 'open';
			else if (p.result && p.categoryId !== null && p.personId !== null) fate = cellExpr(db, p.result.month, p.categoryId, p.personId) === p.result.after ? 'kept' : 'changed';
			return { ...p, fate };
		});
	const r = monthReview(listCategories(db), monthCells(db, prev), listPeople(db).map((x) => x.id), !!st?.approvedAt);
	const row = (x: { id: number; name: string; plan: number; fact: number }) => ({ id: x.id, name: x.name, plan: x.plan, fact: x.fact });
	return {
		month: prev,
		taken,
		over: r.over.slice(0, 5).map(row),
		saved: r.saved.slice(0, 5).map(row),
		fresh: all.filter((p) => p.kind === 'fresh' && p.status !== 'no'),
		stopped: all.filter((p) => p.kind === 'stopped' && p.status !== 'no')
	};
}
