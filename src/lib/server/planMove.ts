import type Database from 'better-sqlite3';
import { listPeople } from './budget.js';
import { setComment } from './comments.js';
import { listCategories, saveCategory } from './frame.js';
import { setTags } from './tags.js';

/**
 * The planner's payments move into the categories (owner 3.12.2026: «давай всё переместим в категории, пусть он
 * будет основным экраном планирования; а תכנון можно убрать»). Once: every planned payment with a sum becomes a
 * part of the plan of its category, for whoever was to pay it (halves, a part each; not divided yet — the first
 * person's), with its name kept as the plan's comment and its «paid» as the tick. A payment that stood under a group
 * or under nothing goes to a category «תכנון». The payments themselves stay in their table, untouched.
 */
export function movePlan(db: Database.Database): { moved: number; loose: number } | null {
	if (db.prepare(`select 1 from settings where key = 'planMoved'`).get()) return null;
	const out = { moved: 0, loose: 0 };
	db.transaction(() => {
		const items = db.prepare(`select id, name, amount, who, person_id as personId, share, category_id as categoryId, month, done from plan_items where amount is not null and amount > 0 order by month, sort_order, id`).all() as
			{ id: number; name: string; amount: number; who: string; personId: number | null; share: number | null; categoryId: number | null; month: string; done: number }[];
		const people = listPeople(db).map((p) => p.id);
		const cats = listCategories(db);
		let looseId: number | null = null;
		const cells = new Map<string, { cat: number; pid: number; month: string; parts: number[]; names: string[]; done: boolean }>();
		for (const it of items) {
			const c = cats.find((x) => x.id === it.categoryId);
			let cat = c && !c.isGroup ? c.id : null;
			if (cat === null) {
				looseId ??= cats.find((x) => !x.isGroup && x.parentId === null && x.name === 'תכנון')?.id ?? saveCategory(db, { name: 'תכנון' });
				cat = looseId;
				out.loose++;
			} else {
				out.moved++;
				// the payment's tags pass to its category
				const names = (db.prepare(`select t.name from tag_links l join tags t on t.id = l.tag_id where l.kind = 'plan' and l.ref_id = ?`).all(it.id) as { name: string }[]).map((r) => r.name);
				const have = (db.prepare(`select t.name from tag_links l join tags t on t.id = l.tag_id where l.kind = 'cat' and l.ref_id = ?`).all(cat) as { name: string }[]).map((r) => r.name);
				if (names.some((n) => !have.includes(n))) setTags(db, 'cat', cat, [...new Set([...have, ...names])]);
			}
			const shares = new Map<number, number>();
			if (it.who === 'person' && it.personId !== null) shares.set(it.personId, it.amount);
			else if (it.who === 'parts' && it.personId !== null && people.length === 2) {
				const mine = Math.max(0, Math.min(it.amount, it.share ?? 0));
				shares.set(it.personId, mine);
				shares.set(people.find((p) => p !== it.personId)!, it.amount - mine);
			} else if (it.who === 'split') {
				const part = Math.trunc(it.amount / people.length);
				people.forEach((p, i) => shares.set(p, part + (i < it.amount - part * people.length ? 1 : 0)));
			} else shares.set(people[0], it.amount);
			for (const [pid, share] of shares) {
				if (!share) continue;
				const key = `${cat}:${pid}:${it.month}`;
				const cell = cells.get(key) ?? { cat, pid, month: it.month, parts: [], names: [], done: true };
				cell.parts.push(share);
				cell.names.push(`${it.name || '—'} ${share / 100}${it.who === 'none' ? ' (не разделено)' : ''}`);
				cell.done = cell.done && !!it.done;
				cells.set(key, cell);
			}
		}
		const get = db.prepare('select plan_expr as planExpr, plan, fact from category_months where category_id = ? and person_id = ? and month = ?');
		const put = db.prepare(
			`insert into category_months (category_id, person_id, month, plan_expr, plan, paid) values (?, ?, ?, ?, ?, ?)
			 on conflict (category_id, person_id, month) do update set plan_expr = excluded.plan_expr, plan = excluded.plan, paid = max(category_months.paid, excluded.paid)`
		);
		for (const c of cells.values()) {
			const cur = get.get(c.cat, c.pid, c.month) as { planExpr: string | null; plan: number | null; fact: number | null } | undefined;
			const typed = [...(cur?.plan ? [cur.planExpr ?? String(cur.plan / 100)] : []), ...c.parts.map((x) => String(x / 100))].join('+');
			put.run(c.cat, c.pid, c.month, typed, (cur?.plan ?? 0) + c.parts.reduce((n, x) => n + x, 0), c.done ? 1 : 0);
			const key = `cell:${c.cat}:${c.pid}:${c.month}:plan`;
			const had = db.prepare('select text from comments where key = ?').get(key) as { text: string } | undefined;
			setComment(db, key, [had?.text, ...c.names].filter(Boolean).join('\n'));
		}
		db.prepare(`insert into settings (key, value) values ('planMoved', ?)`).run(JSON.stringify(out));
	})();
	return out;
}
