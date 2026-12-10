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
	/** single expenses left out, by their keys (`SimItem.key`; the owner 10.12.2026: «играться с цифрами на уровне расходов») */
	drop: string[];
	/**
	 * the parts «за кого» between the two switched off, by their keys (`partKey`; the owner 10.12.2026: «раздел переводы —
	 * то, что переводим мы друг другу, с галочкой включения-выключения»): such an expense stays whole on the one who paid
	 */
	noPart: string[];
	/** the balance's income lines left out of the income, by their ids («детальный список из баланса доходов… включать-выключать») */
	noIncome: number[];
}
export const CUTS = [0, 10, 25, 50] as const;
export const emptyScenario = (): Scenario => ({ out: [], cut: {}, drop: [], noPart: [], noIncome: [] });
export const isEmptyScenario = (sc: Scenario) => !sc.out.length && !Object.keys(sc.cut).length && !sc.drop.length && !sc.noPart.length && !sc.noIncome.length;

/** a scenario as kept, made safe: known shapes only, cuts between 1 and 100 */
export function cleanScenario(raw: unknown): Scenario {
	const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
	const out = Array.isArray(r.out) ? [...new Set(r.out.filter((x): x is number => Number.isInteger(x)))] : [];
	const cut: Record<number, number> = {};
	if (r.cut && typeof r.cut === 'object')
		for (const [k, v] of Object.entries(r.cut as Record<string, unknown>)) if (Number.isInteger(Number(k)) && typeof v === 'number' && v > 0 && v <= 100) cut[Number(k)] = Math.round(v);
	const keys = (x: unknown) => (Array.isArray(x) ? [...new Set(x.filter((k): k is string => typeof k === 'string' && k.length < 40))] : []);
	const noIncome = Array.isArray(r.noIncome) ? [...new Set(r.noIncome.filter((x): x is number => Number.isInteger(x)))] : [];
	return { out, cut, drop: keys(r.drop), noPart: keys(r.noPart), noIncome };
}

export interface SimRow {
	id: number;
	/** its group, or null for one outside any group */
	groupId: number | null;
	amount: number;
	/** what is left of it when the expenses left out one by one are taken away; absent — all of it */
	kept?: number;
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

export function simulate(rows: SimRow[], sc: Pick<Scenario, 'out' | 'cut' | 'drop'>): SimResult {
	const out = new Set(sc.out);
	const res = rows.map((r) => {
		const pct = out.has(r.id) ? 100 : (sc.cut[r.id] ?? 0);
		const kept = r.kept ?? r.amount;
		return { ...r, after: pct ? Math.round((kept * (100 - pct)) / 100) : kept, pct, kept };
	});
	const changes: SimChange[] = res
		.filter((r) => r.pct && r.kept !== r.after)
		.map((r) => ({ id: r.id, kind: out.has(r.id) ? ('out' as const) : ('cut' as const), pct: r.pct, less: r.kept - r.after }))
		.sort((a, b) => b.less - a.less);
	return {
		before: rows.reduce((n, r) => n + r.amount, 0),
		after: res.reduce((n, r) => n + r.after, 0),
		rows: res.map(({ pct: _p, kept: _k, ...r }) => r),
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
export function cutPlans(cells: { categoryId: number; personId: number; fact: number | null }[], sc: Pick<Scenario, 'out' | 'cut' | 'drop'>, people: number[]): { categoryId: number; personId: number; from: number; plan: number }[] {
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
	/** its own key in a scenario: `e<id>` a record, `h<cat>:<person>` typed by hand, `p<cat>:<person>` the plan, `g<card>` a bill's difference */
	key: string;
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
	const items: SimItem[] = expenses.map((e) => ({ key: `e${e.id}`, id: e.id, categoryId: e.categoryId, personId: e.personId, source: sourceOf(e), amount: e.amount, date: e.date, note: e.note, parts: e.parts ?? [] }));
	for (const c of cells) {
		const recs = expenses.filter((e) => e.categoryId === c.categoryId && e.personId === c.personId).reduce((n, e) => n + e.amount, 0);
		const hand = (c.fact ?? recs) - recs;
		if (hand) items.push({ key: `h${c.categoryId}:${c.personId}`, id: null, categoryId: c.categoryId, personId: c.personId, source: 'other', amount: hand, date: null, note: null, parts: [] });
	}
	return items;
}

/**
 * The categories' sums of the sources taken: as paid — whole to the payer; by whom it was for — the parts moved to
 * the other of the two, and a part for someone outside the budget left out (as `assignParts` does with the cells).
 *
 * `outside` (the owner 10.12.2026: «я заплатила за налоговую с личной карты, делится на двоих, и я перевожу на общий
 * счёт половину — а когда фильтрую по картам общего счёта, этого не видно»): by whom, a part between the two of an
 * expense paid from a source not taken moves its category all the same — to the one it was for, from the one who
 * paid — as it moves the transfers. One person's categories then add up to what they transfer.
 */
export function categorySums(items: SimItem[], o: { mode: 'paid' | 'whom'; on: (source: string) => boolean; people: Set<number>; outside?: boolean }): Map<number, number> {
	const out = new Map<number, number>();
	const add = (cat: number, pid: number, a: number) => {
		if (a && o.people.has(pid)) out.set(cat, (out.get(cat) ?? 0) + a);
	};
	for (const it of items) {
		if (!o.on(it.source)) {
			if (o.mode === 'whom' && o.outside)
				for (const p of it.parts)
					if (p.forPersonId !== null && p.forPersonId !== it.personId && !p.returned) {
						add(it.categoryId, p.forPersonId, p.amount);
						add(it.categoryId, it.personId, -p.amount);
					}
			continue;
		}
		if (o.mode === 'paid') {
			add(it.categoryId, it.personId, it.amount);
			continue;
		}
		add(it.categoryId, it.personId, it.amount - it.parts.reduce((n, p) => n + p.amount, 0));
		for (const p of it.parts) if (p.forPersonId !== null) add(it.categoryId, p.forPersonId, p.amount);
	}
	return out;
}

/** a part's own key in a scenario: its item's key and its place among the item's parts */
export const partKey = (it: Pick<SimItem, 'key'>, i: number) => `${it.key}#${i}`;

/** the items with the parts switched off taken away: each such expense is the payer's whole */
export function withoutParts(items: SimItem[], off: Set<string>): SimItem[] {
	if (!off.size) return items;
	return items.map((it) => (it.parts.some((_, i) => off.has(partKey(it, i))) ? { ...it, parts: it.parts.filter((_, i) => !off.has(partKey(it, i))) } : it));
}

/** a part between the two that moves the sums: who paid, for whom, how much (in the scenario) */
export interface PayFlow {
	/** the part's key (`partKey`) */
	key: string;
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
	/** already on the common account for the month, as the balance marks it (a line «уже на общем счёте») */
	reserve: number;
	/** to transfer: paid + whom − already − reserve; below zero — this person gets it back from the other */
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
 * there. `factor` is the scenario's: a category left out gives nothing, a cut one — its share. `reserve` — what each
 * already has on the common account for the month (the balance's lines «уже на общем счёте», the owner 10.12.2026):
 * taken off the transfer; the scenario does not touch it, the money is there.
 */
export function payments(items: SimItem[], on: (source: string) => boolean, people: number[], factor: (categoryId: number) => number = () => 1, outside = true, reserve: Record<number, number> = {}): Payments {
	const by = new Map(people.map((id) => [id, { personId: id, paid: 0, whom: 0, already: 0, reserve: reserve[id] ?? 0, transfer: 0 }]));
	const flows: PayFlow[] = [];
	for (const it of items) {
		const f = factor(it.categoryId);
		if (!f) continue;
		const inside = on(it.source);
		const payer = by.get(it.personId);
		if (inside && payer) payer.paid += Math.round(it.amount * f);
		if (!inside && !outside) continue;
		for (const [i, p] of it.parts.entries()) {
			const to = p.forPersonId === null ? undefined : by.get(p.forPersonId);
			if (!payer || !to || to === payer || (p.returned && !inside)) continue;
			const a = Math.round(p.amount * f);
			if (!a) continue;
			payer.whom -= a;
			to.whom += a;
			if (p.returned) to.already += a;
			flows.push({ key: partKey(it, i), id: it.id, categoryId: it.categoryId, date: it.date, note: it.note, from: it.personId, to: to.personId, amount: a, inside, returned: p.returned });
		}
	}
	const list = [...by.values()].map((p) => ({ ...p, transfer: p.paid + p.whom - p.already - p.reserve }));
	return { people: list, paid: list.reduce((n, p) => n + p.paid, 0), transfer: list.reduce((n, p) => n + p.transfer, 0), flows: flows.sort((a, b) => b.amount - a.amount) };
}

/** a sum already on the common account, set by hand in the simulator, with why (the owner 11.12.2026) */
export interface Reserve {
	id: string;
	personId: number;
	/** agorot, above zero */
	amount: number;
	note: string;
}
export const RESERVES_MAX = 20;
/** kept sums made safe: a person, a whole positive amount, a short why; at most `RESERVES_MAX` */
export function cleanReserves(raw: unknown): Reserve[] {
	if (!Array.isArray(raw)) return [];
	return raw
		.flatMap((x) => {
			const r = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
			const amount = typeof r.amount === 'number' ? Math.round(r.amount) : NaN;
			if (!Number.isInteger(r.personId) || !(amount > 0 && amount < 1e11)) return [];
			const id = typeof r.id === 'string' && /^[a-z0-9]{1,16}$/.test(r.id) ? r.id : Math.random().toString(36).slice(2, 10);
			return [{ id, personId: r.personId as number, amount, note: typeof r.note === 'string' ? r.note.trim().slice(0, 120) : '' }];
		})
		.slice(0, RESERVES_MAX);
}

/** the scenario as a share of each category: left out — nothing, cut — what is left of it */
export const factorOf = (sc: Pick<Scenario, 'out' | 'cut'>) => (id: number) => (sc.out.includes(id) ? 0 : (100 - (sc.cut[id] ?? 0)) / 100);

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
		return gap ? [{ key: `g${b.card}`, id: null, categoryId: GAP, personId: b.personId, source: `card:${b.card}`, amount: gap, date: null, note: null, parts: [] }] : [];
	});
}

// ── what was, what is planned, or both (the owner 10.12.2026) ──────────────────────────────────────────────────────
/*
 * «Когда нет данных — в начале месяца всё только запланировано, к середине есть уже и актуальные выплаты — то
 * планирование + реальные играют роль. Как бы играть данными: только реальными, только запланированными и вместе?»
 * The plan comes in as a source of its own — «план» — so it is taken or left like a card: by the fact — the records
 * alone; by the plan — each cell's plan; together — the records and what each cell's plan still expects beyond them.
 */
export type SimData = 'fact' | 'plan' | 'both';
export const SIM_DATA: SimData[] = ['fact', 'both', 'plan'];
export const PLAN = 'plan';

/** the plan as items: whole (by the plan), or what is left of it beyond the fact (together); a cell switched off gives none */
export function planItems(cells: { categoryId: number; personId: number; plan: number | null; fact: number | null; off?: boolean }[], data: SimData): SimItem[] {
	if (data === 'fact') return [];
	return cells.flatMap((c) => {
		const amount = c.off ? 0 : data === 'plan' ? (c.plan ?? 0) : Math.max(0, (c.plan ?? 0) - (c.fact ?? 0));
		return amount > 0 ? [{ key: `p${c.categoryId}:${c.personId}`, id: null, categoryId: c.categoryId, personId: c.personId, source: PLAN, amount, date: null, note: null, parts: [] }] : [];
	});
}

/** what one item gives to the sums shown, as the categories count it */
export function itemShare(it: SimItem, o: Parameters<typeof categorySums>[1]): number {
	let n = 0;
	for (const v of categorySums([it], o).values()) n += v;
	return n;
}

// ── a search kept under a name (the owner 10.12.2026) ─────────────────────────────────────────────────────────────
/*
 * «Очень часто я фильтрую и делаю те же самые фильтры раз за разом (сколько перевести денег). Почему бы не сохранить
 * поиск и не дать ему имя?» A view keeps how the month is looked at — the sources, the parts of other sources, paid or
 * for whom, the cards' sums, the data, whose — and the categories left out and cut. Not the single expenses: those
 * are one month's. Kept on the server: the same on the phone and on the computer.
 */
export interface SimView {
	id: string;
	name: string;
	off: string[];
	outside: boolean;
	mode: 'paid' | 'whom';
	cardMode: 'bill' | 'records';
	data: SimData;
	view: number | 'all';
	out: number[];
	cut: Record<number, number>;
}
export const VIEWS_MAX = 30;

/** a kept view made safe: known shapes only; one without a name is dropped */
export function cleanView(raw: unknown): SimView | null {
	const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
	const name = typeof r.name === 'string' ? r.name.trim().slice(0, 60) : '';
	if (!name) return null;
	const sc = cleanScenario(r);
	return {
		id: typeof r.id === 'string' && /^[a-z0-9]{1,16}$/.test(r.id) ? r.id : Math.random().toString(36).slice(2, 10),
		name,
		off: Array.isArray(r.off) ? [...new Set(r.off.filter((x): x is string => typeof x === 'string' && x.length < 40))] : [],
		outside: r.outside !== false,
		mode: r.mode === 'whom' ? 'whom' : 'paid',
		cardMode: r.cardMode === 'records' ? 'records' : 'bill',
		data: SIM_DATA.includes(r.data as SimData) ? (r.data as SimData) : 'fact',
		view: Number.isInteger(r.view) ? (r.view as number) : 'all',
		out: sc.out,
		cut: sc.cut
	};
}
export const cleanViews = (raw: unknown): SimView[] => (Array.isArray(raw) ? raw.map(cleanView).filter((v): v is SimView => !!v).slice(0, VIEWS_MAX) : []);

/** the screen is as the view keeps it */
export function sameView(v: SimView, now: Omit<SimView, 'id' | 'name'>): boolean {
	const set = (a: (string | number)[]) => [...a].map(String).sort().join(',');
	const cut = (c: Record<number, number>) => JSON.stringify(Object.entries(c).sort());
	return set(v.off) === set(now.off) && v.outside === now.outside && v.mode === now.mode && v.cardMode === now.cardMode && v.data === now.data && v.view === now.view && set(v.out) === set(now.out) && cut(v.cut) === cut(now.cut);
}
