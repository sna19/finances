/**
 * The simulator (the owner 6.12.2026: «понять, как складывались расходы — без налогов, без тех или иных категорий
 * или групп, какие суммы получались… для понимания и симуляции, а также для формирования следующего месяца»): a
 * month's expenses by category, some left out to see the month without them, some cut by a share to see what a
 * smaller month would be. Nothing here changes the month: the scenario is kept on the device, and only what the
 * owner confirms goes into the next month's plan.
 */

export interface Scenario {
	/** the categories left out of the picture (a tax, a one-time purchase): the month «without» them */
	out: number[];
	/** a category cut by a share, in percent: the month «with less» of it */
	cut: Record<number, number>;
}
export const CUTS = [0, 10, 25, 50] as const;
export const emptyScenario = (): Scenario => ({ out: [], cut: {} });

/** a scenario as kept, made safe: known shapes only, cuts between 1 and 100 */
export function cleanScenario(raw: unknown): Scenario {
	const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
	const out = Array.isArray(r.out) ? [...new Set(r.out.filter((x): x is number => Number.isInteger(x)))] : [];
	const cut: Record<number, number> = {};
	if (r.cut && typeof r.cut === 'object')
		for (const [k, v] of Object.entries(r.cut as Record<string, unknown>)) if (Number.isInteger(Number(k)) && typeof v === 'number' && v > 0 && v <= 100) cut[Number(k)] = Math.round(v);
	return { out, cut };
}

export interface SimRow {
	id: number;
	/** its group, or null for one outside any group */
	groupId: number | null;
	amount: number;
}
export interface SimChange {
	id: number;
	kind: 'out' | 'cut';
	pct: number;
	/** how much less the month is for it */
	less: number;
}
export interface SimResult {
	/** every category's sum as it is, and in the scenario */
	before: number;
	after: number;
	rows: (SimRow & { after: number })[];
	/** what changed, the biggest first */
	changes: SimChange[];
}

export function simulate(rows: SimRow[], sc: Scenario): SimResult {
	const out = new Set(sc.out);
	const res = rows.map((r) => {
		const pct = out.has(r.id) ? 100 : (sc.cut[r.id] ?? 0);
		return { ...r, after: pct ? Math.round((r.amount * (100 - pct)) / 100) : r.amount, pct };
	});
	const changes: SimChange[] = res
		.filter((r) => r.pct && r.amount !== r.after)
		.map((r) => ({ id: r.id, kind: out.has(r.id) ? ('out' as const) : ('cut' as const), pct: r.pct, less: r.amount - r.after }))
		.sort((a, b) => b.less - a.less);
	return {
		before: rows.reduce((n, r) => n + r.amount, 0),
		after: res.reduce((n, r) => n + r.after, 0),
		rows: res.map(({ pct: _p, ...r }) => r),
		changes
	};
}

/**
 * The parts of a whole for a segmented bar: the biggest `max − 1` as they are, the rest folded into one «other»
 * (key null). Each part keeps its key, so its colour follows the thing and not its place.
 */
export function topParts<K>(parts: { key: K; amount: number }[], max = 6): { key: K | null; amount: number }[] {
	const pos = parts.filter((p) => p.amount > 0).sort((a, b) => b.amount - a.amount);
	if (pos.length <= max) return pos;
	const head = pos.slice(0, max - 1);
	return [...head, { key: null, amount: pos.slice(max - 1).reduce((n, p) => n + p.amount, 0) }];
}

/**
 * The cuts made a plan for the next month: each person's sum of the category this month less its share, rounded to
 * ten shekels. A category left out is not a plan of zero — it is only out of the picture — so it gives nothing.
 */
export function cutPlans(cells: { categoryId: number; personId: number; fact: number | null }[], sc: Scenario, people: number[]): { categoryId: number; personId: number; from: number; plan: number }[] {
	const out = new Set(sc.out);
	const res: { categoryId: number; personId: number; from: number; plan: number }[] = [];
	for (const [k, pct] of Object.entries(sc.cut)) {
		const id = Number(k);
		if (out.has(id) || !pct) continue;
		for (const pid of people) {
			const from = cells.filter((c) => c.categoryId === id && c.personId === pid).reduce((n, c) => n + (c.fact ?? 0), 0);
			if (from <= 0) continue;
			res.push({ categoryId: id, personId: pid, from, plan: Math.round((from * (100 - pct)) / 100 / 1000) * 1000 });
		}
	}
	return res;
}

// ── where the money came from, and who carries it (the owner 6.12.2026) ──────────────────────────────────────────
/*
 * «Две карточки привязаны к общему счёту, и оттуда снимаются деньги; зарплаты заходят на личные счета — каждый месяц
 * мы должны перевести на общий счёт сумму, чтобы покрыть расходы карточек… второй человек периодически оплачивает расходы
 * семьи, и это должно быть напополам… значит, я переведу больше… "за кого" берёт на себя роль балансировки». The
 * month is read record by record: each knows its source (a card, the bank, cash, typed by hand) and its parts for
 * someone else. The simulator may take only some sources; what each pays on them is then settled by the parts.
 */

export interface SimPart {
	forPersonId: number | null;
	other: string | null;
	amount: number;
	returned: boolean;
}
/** a record of the month, or what was typed into a cell beside its records (`id` null) */
export interface SimItem {
	id: number | null;
	categoryId: number;
	/** who paid */
	personId: number;
	/** card:<last4> | bank | cash | other */
	source: string;
	amount: number;
	date: string | null;
	note: string | null;
	parts: SimPart[];
}

/** a record's source: its card, the bank's standing order, cash — or typed with no card */
export const sourceOf = (e: { card?: string; source?: string; cash: boolean }) => (e.card ? `card:${e.card}` : e.source === 'bank' ? 'bank' : e.cash ? 'cash' : 'other');

/** the month's records, and what each cell holds beyond them (typed by hand: no source but «other») */
export function simItems(
	cells: { categoryId: number; personId: number; fact: number | null }[],
	expenses: { id: number; categoryId: number; personId: number; amount: number; date: string; note: string | null; cash: boolean; card?: string; source?: string; parts?: SimPart[] }[]
): SimItem[] {
	const items: SimItem[] = expenses.map((e) => ({ id: e.id, categoryId: e.categoryId, personId: e.personId, source: sourceOf(e), amount: e.amount, date: e.date, note: e.note, parts: e.parts ?? [] }));
	for (const c of cells) {
		const recs = expenses.filter((e) => e.categoryId === c.categoryId && e.personId === c.personId).reduce((n, e) => n + e.amount, 0);
		const hand = (c.fact ?? recs) - recs;
		if (hand) items.push({ id: null, categoryId: c.categoryId, personId: c.personId, source: 'other', amount: hand, date: null, note: null, parts: [] });
	}
	return items;
}

/**
 * The categories' sums of the sources taken: as paid — whole to the payer; by whom it was for — the parts moved to
 * the other of the two, and a part for someone outside the budget left out (as `assignParts` does with the cells).
 */
export function categorySums(items: SimItem[], o: { mode: 'paid' | 'whom'; on: (source: string) => boolean; people: Set<number> }): Map<number, number> {
	const out = new Map<number, number>();
	const add = (cat: number, pid: number, a: number) => {
		if (a && o.people.has(pid)) out.set(cat, (out.get(cat) ?? 0) + a);
	};
	for (const it of items) {
		if (!o.on(it.source)) continue;
		if (o.mode === 'paid') {
			add(it.categoryId, it.personId, it.amount);
			continue;
		}
		add(it.categoryId, it.personId, it.amount - it.parts.reduce((n, p) => n + p.amount, 0));
		for (const p of it.parts) if (p.forPersonId !== null) add(it.categoryId, p.forPersonId, p.amount);
	}
	return out;
}

/** a part between the two that moves the sums: who paid, for whom, how much (in the scenario) */
export interface PayFlow {
	id: number | null;
	categoryId: number;
	date: string | null;
	note: string | null;
	from: number;
	to: number;
	amount: number;
	/** paid from a source taken: otherwise it is settled through the transfers all the same */
	inside: boolean;
	/** the other put it in beforehand: it is not transferred again */
	returned: boolean;
}
export interface PayPerson {
	personId: number;
	/** what was charged to this person's sources taken */
	paid: number;
	/** what the parts move: + paid for this person by the other, − paid by this person for the other */
	whom: number;
	/** put in beforehand for the other's payment from a source taken (a part «уже внёс») */
	already: number;
	/** to transfer: paid + whom − already; below zero — this person gets it back from the other */
	transfer: number;
}
export interface Payments {
	people: PayPerson[];
	paid: number;
	transfer: number;
	flows: PayFlow[];
}

/**
 * Who pays how much for the sources taken, and how much each transfers when the parts «за кого» are settled. A part
 * not yet paid back moves the sum whatever its source: one who paid for the other from a personal account transfers
 * that much less. A part put in beforehand counts only where it was paid from a source taken: the money is already
 * there. `factor` is the scenario's: a category left out gives nothing, a cut one — its share.
 */
export function payments(items: SimItem[], on: (source: string) => boolean, people: number[], factor: (categoryId: number) => number = () => 1): Payments {
	const by = new Map(people.map((id) => [id, { personId: id, paid: 0, whom: 0, already: 0, transfer: 0 }]));
	const flows: PayFlow[] = [];
	for (const it of items) {
		const f = factor(it.categoryId);
		if (!f) continue;
		const inside = on(it.source);
		const payer = by.get(it.personId);
		if (inside && payer) payer.paid += Math.round(it.amount * f);
		for (const p of it.parts) {
			const to = p.forPersonId === null ? undefined : by.get(p.forPersonId);
			if (!payer || !to || to === payer || (p.returned && !inside)) continue;
			const a = Math.round(p.amount * f);
			if (!a) continue;
			payer.whom -= a;
			to.whom += a;
			if (p.returned) to.already += a;
			flows.push({ id: it.id, categoryId: it.categoryId, date: it.date, note: it.note, from: it.personId, to: to.personId, amount: a, inside, returned: p.returned });
		}
	}
	const list = [...by.values()].map((p) => ({ ...p, transfer: p.paid + p.whom - p.already }));
	return { people: list, paid: list.reduce((n, p) => n + p.paid, 0), transfer: list.reduce((n, p) => n + p.transfer, 0), flows: flows.sort((a, b) => b.amount - a.amount) };
}

/** the scenario as a share of each category: left out — nothing, cut — what is left of it */
export const factorOf = (sc: Scenario) => (id: number) => (sc.out.includes(id) ? 0 : (100 - (sc.cut[id] ?? 0)) / 100);

// ── the cards as their statements charge them (the owner 9.12.2026) ───────────────────────────────────────────────
/*
 * «Реально по двум картам семейного счёта — … Но в симуляторе это не те цифры… мне очень важно, чтобы реальные цифры
 * были в симуляторе». The records of a card may not add up to its bill: a line skipped, moved to another month, not yet
 * written, a record edited. Taken «по выписке», each card counts as its bill: what the records do not have goes in as
 * one more «category» — not yet sorted — so the sums and the transfers are the real ones.
 */

/** the «category» of what a card's bill has and the month's records of it do not */
export const GAP = -1;

/** an item for each card whose bill differs from its records: the difference, charged to the card's owner */
export function gapItems(items: SimItem[], bills: { card: string; personId: number; bill: number }[]): SimItem[] {
	return bills.flatMap((b) => {
		const recs = items.filter((it) => it.source === `card:${b.card}`).reduce((n, it) => n + it.amount, 0);
		const gap = b.bill - recs;
		return gap ? [{ id: null, categoryId: GAP, personId: b.personId, source: `card:${b.card}`, amount: gap, date: null, note: null, parts: [] }] : [];
	});
}
