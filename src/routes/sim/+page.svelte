<script lang="ts">
	import { onMount } from 'svelte';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
	import NotebookPen from '@lucide/svelte/icons/notebook-pen';
	import CalendarPlus from '@lucide/svelte/icons/calendar-plus';
	import CreditCard from '@lucide/svelte/icons/credit-card';
	import Landmark from '@lucide/svelte/icons/landmark';
	import Banknote from '@lucide/svelte/icons/banknote';
	import PenLine from '@lucide/svelte/icons/pen-line';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import ClipboardList from '@lucide/svelte/icons/clipboard-list';
	import Bookmark from '@lucide/svelte/icons/bookmark';
	import BookmarkPlus from '@lucide/svelte/icons/bookmark-plus';
	import Pencil from '@lucide/svelte/icons/pencil';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import Save from '@lucide/svelte/icons/save';
	import Undo2 from '@lucide/svelte/icons/undo-2';
	import Split from '@lucide/svelte/icons/split';
	import Plus from '@lucide/svelte/icons/plus';
	import HelpIcon from '#lib/help/HelpIcon.svelte';
	import Money from '#lib/Money.svelte';
	import MonthNav from '#lib/MonthNav.svelte';
	import Sheet from '#lib/Sheet.svelte';
	import ViewSwitch from '#lib/ViewSwitch.svelte';
	import { foldable } from '#lib/fold.js';
	import { openDiary } from '#lib/diary.svelte.js';
	import { addMonths, evalAmount, fmt } from '#lib/money.js';
	import { colorOf } from '#lib/palette.js';
	import { assignParts } from '#lib/shared.js';
	import { CUTS, type Reserve, withoutParts, categorySums, cleanScenario, cutPlans, emptyScenario, factorOf, GAP, gapItems, isEmptyScenario, itemShare, payments, planItems, sameView, SIM_DATA, simItems, simulate, topParts, type Scenario, type SimData, type SimItem, type SimView } from '#lib/sim.js';
	import type { BillGap } from '#lib/statements.js';
	import type { Category, Cell } from '#lib/frame.js';
	import type { Expense } from '#lib/month.js';
	import { i18n, monthName, t } from '#lib/i18n.svelte.js';
	import { api, ui } from '#lib/ui.svelte.js';

	/**
	 * The simulator (the owner 6.12.2026: «как менялась общая цифра в результате исключения того или другого… для
	 * понимания и симуляции, а также для формирования следующего месяца… начать уже в анализе текущего делать
	 * заключения»): the month's expenses as they were and in a scenario — some categories or whole groups left out,
	 * some cut by a share. Two bars on one scale show the whole and its groups before and after, against the income;
	 * the list below ranks the groups and holds the switches; what changed is listed, and becomes a conclusion in the
	 * diary or the next month's plan. The scenario is the device's own, one for each month.
	 */
	type BalLine = { id: number; personId: number; section: string; label: string; amount: number | null; covers: boolean };
	interface Frame {
		people: { id: number; name: string; color: string }[];
		categories: Category[];
		cells: Cell[];
		expenses: Expense[];
		money: { personId: number; income: number; received: number; passed: number; covers?: { label: string; amount: number }[] }[];
		incomes?: BalLine[];
		starts?: BalLine[];
		reserves?: Reserve[];
	}
	let data = $state<Frame | null>(null);
	let problem = $state<string | null>(null);
	let toast = $state<string | null>(null);

	async function load(m = ui.month) {
		ui.month = m;
		problem = null;
		try {
			const [d, b] = await Promise.all([api(`/api/frame?m=${m}`), api(`/api/bills?m=${m}`).catch(() => [])]);
			data = d;
			bills = b;
			sc = readScenario(m);
		} catch (e) {
			problem = (e as Error).message;
		}
	}
	onMount(() => {
		load();
		api('/api/sim-views')
			.then((v) => (views = v))
			.catch(() => {});
		try {
			if (localStorage.getItem(MODE) === 'whom') mode = 'whom';
			if (localStorage.getItem(CARDS) === 'records') cardMode = 'records';
			const d = localStorage.getItem(DATA);
			if (SIM_DATA.includes(d as SimData)) dataMode = d as SimData;
			if (localStorage.getItem(OUTSIDE) === 'no') outside = false;
			const o = JSON.parse(localStorage.getItem(OFF) ?? '[]');
			if (Array.isArray(o)) off = o.filter((x): x is string => typeof x === 'string');
		} catch {
			/* a private window */
		}
	});

	// ── the scenario, kept on the device for each month ───────────────────────────────────────────────────────────
	let sc = $state<Scenario>(emptyScenario());
	const KEY = (m: string) => `finances-sim:${m}`;
	function readScenario(m: string): Scenario {
		try {
			return cleanScenario(JSON.parse(localStorage.getItem(KEY(m)) ?? 'null'));
		} catch {
			return emptyScenario();
		}
	}
	function save(next: Scenario) {
		sc = next;
		try {
			if (isEmptyScenario(next)) localStorage.removeItem(KEY(ui.month));
			else localStorage.setItem(KEY(ui.month), JSON.stringify(next));
		} catch {
			/* a private window keeps it until the page is left */
		}
	}
	const isOut = (id: number) => sc.out.includes(id);
	function setOut(ids: number[], out: boolean) {
		const s = new Set(sc.out);
		for (const id of ids) out ? s.add(id) : s.delete(id);
		save({ ...sc, out: [...s] });
	}
	function setCut(id: number, pct: number) {
		const cut = { ...sc.cut };
		if (pct) cut[id] = pct;
		else delete cut[id];
		save({ ...sc, cut });
	}
	/** a single expense left out of the month, or taken back */
	const toggleDrop = (key: string) => save({ ...sc, drop: sc.drop.includes(key) ? sc.drop.filter((k) => k !== key) : [...sc.drop, key] });
	/** parts «за кого» switched off or on, one or all (the owner 10.12.2026: «с галочкой включения-выключения… или все») */
	function setParts(keys: string[], on: boolean) {
		const s = new Set(sc.noPart);
		for (const k of keys) on ? s.delete(k) : s.add(k);
		save({ ...sc, noPart: [...s] });
	}
	/** income lines of the balance left out of the income, or taken back */
	function setIncomes(ids: number[], on: boolean) {
		const s = new Set(sc.noIncome);
		for (const id of ids) on ? s.delete(id) : s.add(id);
		save({ ...sc, noIncome: [...s] });
	}

	// ── the month's expenses: as paid, or by whom they were for ───────────────────────────────────────────────────
	const MODE = 'finances-balance-mode';
	let mode = $state<'paid' | 'whom'>('paid');
	function setMode(m: 'paid' | 'whom') {
		mode = m;
		try {
			localStorage.setItem(MODE, m);
		} catch {
			/* a private window */
		}
	}
	const shown = $derived((data?.people ?? []).filter((p) => ui.view === 'all' || p.id === ui.view));
	const shownIds = $derived(new Set(shown.map((p) => p.id)));
	const cells = $derived(data ? (mode === 'whom' ? assignParts(data.cells, data.expenses).cells : data.cells) : []);
	const leaves = $derived((data?.categories ?? []).filter((c) => !c.isGroup));

	// ── the cards: as their statements charge them, or as the month's records add up ─────────────────────────────
	/** each card's bill in the month's statements, and why its records differ */
	let bills = $state<BillGap[]>([]);
	const CARDS = 'finances-sim-cards';
	/** «по выписке» (the real sums, the owner 9.12.2026) or «по записям» (only what is sorted into categories) */
	let cardMode = $state<'bill' | 'records'>('bill');
	function setCardMode(m: 'bill' | 'records') {
		cardMode = m;
		try {
			localStorage.setItem(CARDS, m);
		} catch {
			/* a private window */
		}
	}
	let gapOpen = $state(false);

	// ── what was, what is planned, or both (the owner 10.12.2026) ─────────────────────────────────────────────────
	const DATA = 'finances-sim-data';
	let dataMode = $state<SimData>('fact');
	function setData(d: SimData) {
		dataMode = d;
		try {
			localStorage.setItem(DATA, d);
		} catch {
			/* a private window */
		}
	}

	// ── where the money came from: a card, the bank, cash, typed by hand — some may be taken alone ───────────────────
	/** the record by record month: each knows its source and its parts for someone else */
	const records = $derived(data && dataMode !== 'plan' ? simItems(data.cells, data.expenses) : []);
	/** by the statements: each card's difference from its bill — not yet in a category — goes in too */
	const gaps = $derived(cardMode === 'bill' && dataMode !== 'plan' ? gapItems(records, bills) : []);
	/** the plan as a source of its own: whole, or what it still expects beyond the fact */
	const plans = $derived(data ? planItems(data.cells, dataMode) : []);
	const items = $derived([...records, ...gaps, ...plans]);
	/** the single expenses left out in the scenario, and what is kept */
	const dropped = $derived(new Set(sc.drop));
	const kept = $derived(items.filter((it) => !dropped.has(it.key)));
	/** and the parts «за кого» switched off: such an expense stays whole on the one who paid */
	const partsOff = $derived(new Set(sc.noPart));
	const used = $derived(withoutParts(kept, partsOff));
	/** the parts between the two of the sources not taken: in the transfers and, by whom, in the categories (the owner 10.12.2026) */
	const OUTSIDE = 'finances-sim-outside';
	let outside = $state(true);
	function setOutside(v: boolean) {
		outside = v;
		try {
			localStorage.setItem(OUTSIDE, v ? 'yes' : 'no');
		} catch {
			/* a private window */
		}
	}
	const between = (it: SimItem) => it.parts.filter((p) => p.forPersonId !== null && p.forPersonId !== it.personId && !p.returned).reduce((n, p) => n + p.amount, 0);
	const outsideParts = $derived(used.filter((it) => !on(it.source)).reduce((n, it) => n + between(it), 0));
	/** the differences of the cards taken: what the sums hold beyond the categories */
	const gapTaken = $derived(gaps.filter((g) => on(g.source) && shownIds.has(g.personId)).reduce((n, g) => n + g.amount, 0));
	const OFF = 'finances-sim-off';
	/** the sources left out — kept for every month: the cards charged to the common account stay chosen */
	let off = $state<string[]>([]);
	function setOff(next: string[]) {
		off = next;
		try {
			if (next.length) localStorage.setItem(OFF, JSON.stringify(next));
			else localStorage.removeItem(OFF);
		} catch {
			/* a private window */
		}
	}
	const on = (k: string) => !off.includes(k);
	const toggleSrc = (k: string) => setOff(on(k) ? [...off, k] : off.filter((x) => x !== k));
	const SRC_ORDER = ['bank', 'cash', 'other', 'plan'];
	const sources = $derived.by(() => {
		const by = new Map<string, { key: string; amount: number; payers: Map<number, number>; name: string | null }>();
		for (const it of items) {
			const s = by.get(it.source) ?? { key: it.source, amount: 0, payers: new Map(), name: null };
			s.amount += it.amount;
			s.payers.set(it.personId, (s.payers.get(it.personId) ?? 0) + it.amount);
			if (it.id !== null && !s.name) s.name = data?.expenses.find((e) => e.id === it.id)?.cardName ?? null;
			if (!s.name && it.source.startsWith('card:')) s.name = bills.find((b) => `card:${b.card}` === it.source)?.name ?? null;
			by.set(it.source, s);
		}
		return [...by.values()]
			.filter((s) => s.amount)
			.map((s) => ({ ...s, card: s.key.startsWith('card:') ? s.key.slice(5) : null, personId: [...s.payers].sort((a, b) => b[1] - a[1])[0][0] }))
			.sort((a, b) => (a.card ? 0 : 1 + SRC_ORDER.indexOf(a.key)) - (b.card ? 0 : 1 + SRC_ORDER.indexOf(b.key)) || b.amount - a.amount);
	});
	const srcLabel = (s: (typeof sources)[number]) => (s.card ? `••${s.card}${s.name && !s.name.includes(s.card) ? ` ${s.name}` : ''}` : t(`sim.src.${s.key}` as 'sim.src.bank'));
	/** only some sources taken: the income is not compared with them, the transfers lead */
	const filtered = $derived(sources.some((s) => !on(s.key)));
	/** nothing taken: nothing is charged, nothing is transferred — the parts between the two wait for a source */
	const none = $derived(sources.length > 0 && sources.every((s) => !on(s.key)));
	const takenNames = $derived(sources.filter((s) => on(s.key)).map(srcLabel).join(', '));

	const opts = $derived({ mode, on, people: shownIds, outside });
	const sums = $derived(categorySums(items, opts));
	const keptSums = $derived(categorySums(used, opts));
	const rows = $derived(
		[...leaves.map((c) => ({ id: c.id, groupId: c.parentId, amount: sums.get(c.id) ?? 0, kept: keptSums.get(c.id) ?? 0 })), { id: GAP, groupId: GAP, amount: sums.get(GAP) ?? 0, kept: keptSums.get(GAP) ?? 0 }].filter((r) => r.amount !== 0 || r.kept !== 0)
	);
	const res = $derived(simulate(rows, sc));
	const afterOf = (id: number) => res.rows.find((r) => r.id === id)?.after ?? 0;
	const name = (id: number | null) => (id === null || id === 0 ? t('sum.loose') : id === GAP ? t('sim.gap') : (data?.categories.find((c) => c.id === id)?.name ?? ''));
	/** income without what the other passed; as paid, what was passed between the two moves it from one to the other */
	const incomeAll = $derived(shown.reduce((n, p) => {
		const m = data?.money.find((x) => x.personId === p.id);
		return n + (m ? (mode === 'paid' ? m.income - m.passed : m.income - m.received) : 0);
	}, 0));
	/** the balance's income lines of those shown, each to switch off (the owner 10.12.2026: «доходы — из баланса… включать-выключать») */
	const incomeLines = $derived((data?.incomes ?? []).filter((l): l is typeof l & { amount: number } => !!l.amount && l.amount > 0 && shownIds.has(l.personId)));
	const incomesOff = $derived(new Set(sc.noIncome));
	const incomeOff = $derived(incomeLines.filter((l) => incomesOff.has(l.id)).reduce((n, l) => n + l.amount, 0));
	/** as paid, what passed between the two moves the income too: not a line of the balance, so not switched */
	const incomeMoved = $derived(incomeAll - incomeLines.reduce((n, l) => n + l.amount, 0));
	const income = $derived(incomeAll - incomeOff);

	/** the groups, the biggest first by the month as it was: their order and colours do not move with the switches */
	const groups = $derived.by(() => {
		const keys = [...new Set(rows.map((r) => r.groupId ?? 0))];
		return keys
			.map((k) => {
				const items = rows.filter((r) => (r.groupId ?? 0) === k).sort((a, b) => b.amount - a.amount);
				return { id: k, name: name(k), items, before: items.reduce((n, r) => n + r.amount, 0), after: items.reduce((n, r) => n + afterOf(r.id), 0) };
			})
			.sort((a, b) => b.before - a.before);
	});
	const top = $derived(Math.max(1, ...groups.map((g) => g.before)));
	let open = $state<number[]>([]);
	const toggle = (id: number) => (open = open.includes(id) ? open.filter((x) => x !== id) : [...open, id]);

	// ── a category's expenses, one by one (the owner 10.12.2026: «нажать на категорию — и откроется дерево всех расходов») ──
	let openCats = $state<number[]>([]);
	const toggleCat = (id: number) => (openCats = openCats.includes(id) ? openCats.filter((x) => x !== id) : [...openCats, id]);
	const srcText = (source: string) => (source.startsWith('card:') ? `••${source.slice(5)}` : t(`sim.src.${source}` as 'sim.src.bank'));
	/** what an item is called: its note, or what kind of sum it is */
	const itemName = (it: SimItem) => it.note || (it.key.startsWith('h') ? t('sim.item.hand') : it.key.startsWith('p') ? t('sim.item.plan') : it.key.startsWith('g') ? t('sim.gap') : srcText(it.source));
	/** the items of a category as the sums shown count them, the biggest first */
	const catItems = (id: number) =>
		items
			.filter((it) => it.categoryId === id)
			.map((it) => ({ it, share: itemShare(it, opts), outside: !on(it.source) }))
			.filter((x) => x.share !== 0)
			.sort((a, b) => Math.abs(b.share) - Math.abs(a.share));

	// ── the picture: two bars on one scale, the groups in a fixed order, the income as a mark ─────────────────────
	const SLOTS = { light: ['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4'], dark: ['#3987e5', '#d95926', '#199e70', '#c98500', '#d55181'] };
	const shownParts = $derived(topParts(groups.map((g) => ({ key: g.id, amount: g.before })), 6));
	const colorOfGroup = (k: number | null) => {
		const i = shownParts.findIndex((p) => p.key === k);
		return k === null || i < 0 || i >= 5 ? 'var(--muted)' : SLOTS[ui.dark ? 'dark' : 'light'][i];
	};
	/** a bar's blocks, in the parts' order: the folded rest gets what the named parts leave */
	function blocks(which: 'before' | 'after') {
		const named = shownParts.filter((p) => p.key !== null);
		const out = named.map((p) => ({ key: p.key, amount: Math.max(0, groups.find((g) => g.id === p.key)![which]) }));
		if (shownParts.some((p) => p.key === null)) {
			const rest = groups.filter((g) => !named.some((p) => p.key === g.id)).reduce((n, g) => n + Math.max(0, g[which]), 0);
			out.push({ key: null, amount: rest });
		}
		return out;
	}
	/** who pays the sources taken, and how much each transfers with the parts «за кого» settled — in the scenario */
	/** already on the common account, as the balance marks it: each one transfers that much less */
	const reserve = $derived(Object.fromEntries((data?.money ?? []).map((m) => [m.personId, (m.covers ?? []).reduce((n, c) => n + c.amount, 0) + hand.filter((r) => r.personId === m.personId).reduce((n, r) => n + r.amount, 0)])));
	const pay = $derived(payments(used, on, (data?.people ?? []).map((p) => p.id), factorOf(sc), outside, reserve));
	/** every part between the two that the transfers settle now — the ones switched off too, to switch them back */
	const flowsAll = $derived(payments(kept, on, (data?.people ?? []).map((p) => p.id), factorOf(sc), outside, reserve).flows);
	const flowsOn = $derived(flowsAll.filter((f) => !partsOff.has(f.key)));
	const incomesOn = $derived(incomeLines.filter((l) => !incomesOff.has(l.id)));
	/**
	 * the balance's lines that add money — on the accounts and the incomes — each to mark «уже на общем счёте» right here
	 * (the owner 11.12.2026: «где в симуляторе тот самый случай уже имеющихся там денег… их я и хочу пометить»). The
	 * same mark as in the balance's «⋯»: one fact, kept with the line.
	 */
	const plusLines = $derived([...(data?.starts ?? []), ...(data?.incomes ?? [])].filter((l): l is BalLine & { amount: number } => !!l.amount && l.amount > 0));
	let marking = $state<number | null>(null);
	/** sums set by hand, with why: the month's own, kept on the server; none by default — it is the exception */
	const hand = $derived(data?.reserves ?? []);
	let draft = $state<{ id: string | null; personId: number; amount: string; note: string } | null>(null);
	const editHand = (r: Reserve) => (draft = { id: r.id, personId: r.personId, amount: String(r.amount / 100), note: r.note });
	async function saveHand(next: Reserve[]) {
		try {
			const r = await api('/api/month', { action: 'reserves', month: ui.month, reserves: next });
			if (data) data.reserves = r.reserves;
			draft = null;
		} catch (e) {
			toast = (e as Error).message;
		}
	}
	function submitHand() {
		const amount = evalAmount(draft?.amount);
		if (!draft || !amount || amount <= 0 || !draft.note.trim()) return;
		const r = { id: draft.id ?? Math.random().toString(36).slice(2, 10), personId: draft.personId, amount, note: draft.note.trim() };
		saveHand(draft.id ? hand.map((x) => (x.id === draft!.id ? r : x)) : [...hand, r]);
	}
	async function markCovers(id: number, covers: boolean) {
		marking = id;
		try {
			await api('/api/lines', { action: 'edit', id, covers });
			data = await api(`/api/frame?m=${ui.month}`);
		} catch (e) {
			toast = (e as Error).message;
		} finally {
			marking = null;
		}
	}
	const two = $derived((data?.people.length ?? 0) > 1 && !none);
	const payTransfer = $derived(pay.people.reduce((n, p) => n + Math.max(0, p.transfer), 0));
	/** one scale for every bar of the screen: the groups and the payers are read against each other */
	const scale = $derived(Math.max(1, res.before, filtered ? 0 : income, two ? pay.paid : 0, two ? payTransfer : 0));
	const pctOf = (n: number, of: number) => (of > 0 ? Math.round((n / of) * 100) : 0);
	const less = $derived(res.before - res.after);

	// ── what changed: a conclusion for the diary, the cuts for the next month's plan ──────────────────────────────
	const next = $derived(addMonths(ui.month, 1));
	const changeText = (c: (typeof res.changes)[number]) => (c.kind === 'out' ? `${t('sim.without')} «${name(c.id)}»` : `«${name(c.id)}» −${c.pct}%`);
	/** a group left out whole reads as one line, not as each of its categories */
	const changes = $derived.by(() => {
		const out: { key: string; label: string; pct?: number; less: number; undo: () => void }[] = [];
		const done = new Set<number>();
		for (const g of groups) {
			const ids = g.items.map((r) => r.id);
			if (g.id !== 0 && ids.length > 1 && ids.every(isOut)) {
				const less = g.items.reduce((n, r) => n + (r.kept ?? r.amount), 0) - g.after;
				out.push({ key: `g${g.id}`, label: `${t('sim.without')} «${g.name}»`, less, undo: () => setOut(ids, false) });
				ids.forEach((i) => done.add(i));
			}
		}
		for (const c of res.changes) if (!done.has(c.id)) out.push({ key: `c${c.id}`, label: c.kind === 'out' ? changeText(c) : `«${name(c.id)}»`, pct: c.kind === 'cut' ? c.pct : undefined, less: c.less, undo: () => (c.kind === 'out' ? setOut([c.id], false) : setCut(c.id, 0)) });
		// a single expense left out: what it gave to the sums shown
		for (const it of items)
			if (dropped.has(it.key)) {
				const less = itemShare(it, opts);
				if (less) out.push({ key: `d${it.key}`, label: `${t('sim.without')} «${itemName(it)}» · ${name(it.categoryId)}`, less, undo: () => toggleDrop(it.key) });
			}
		return out.sort((a, b) => b.less - a.less);
	});
	const shekels = (n: number) => fmt(Math.round(n / 100) * 100, i18n.locale);
	function toDiary() {
		const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
		const lines = changes.map((c) => `<li>${esc(c.label)}${c.pct ? ` −${c.pct}%` : ''}: −${shekels(c.less)}</li>`).join('');
		const who = ui.view === 'all' ? t('view.all') : (shown[0]?.name ?? '');
		const from = (filtered ? `<p>${esc(t('sim.src'))}: ${esc(takenNames)}</p>` : '') + (dataMode !== 'fact' ? `<p>${esc(t('sim.data'))}: ${esc(t(`sim.data.${dataMode}`))}</p>` : '');
		const transfers = two ? `<p>${esc(t('sim.pay.transfer'))}: ${pay.people.map((p) => `${esc(person(p.personId)?.name ?? '')} ${shekels(p.transfer)}`).join(' · ')}</p>` : '';
		const body = `<p><b>${esc(t('sim.title'))} · ${esc(monthName(ui.month))} · ${esc(who)}</b></p>${from}<p>${esc(t('sim.asis'))}: ${shekels(res.before)} → ${esc(t('sim.scenario'))}: ${shekels(res.after)} (−${shekels(less)})</p>${lines ? `<ul>${lines}</ul>` : ''}${transfers}<p></p>`;
		openDiary({ kind: 'decide', subject: `month:${next}`, body });
	}
	let planning = $state<{ categoryId: number; personId: number; from: number; plan: number; now: number | null }[] | null>(null);
	let busy = $state(false);
	async function openPlan() {
		if (!data) return;
		const list = cutPlans(cells, sc, shown.map((p) => p.id));
		try {
			const n: Frame = await api(`/api/frame?m=${next}`);
			planning = list.map((x) => ({ ...x, now: n.cells.find((c) => c.categoryId === x.categoryId && c.personId === x.personId)?.plan ?? null }));
		} catch (e) {
			problem = (e as Error).message;
		}
	}
	async function applyPlan() {
		if (!planning) return;
		busy = true;
		try {
			for (const x of planning) await api('/api/frame', { action: 'cell', month: next, personId: x.personId, categoryId: x.categoryId, planExpr: String(x.plan / 100), planOpen: true });
			toast = `${t('sim.plan.done')}: ${monthName(next)}`;
			planning = null;
		} catch (e) {
			problem = (e as Error).message;
		} finally {
			busy = false;
		}
	}
	const person = (id: number) => data?.people.find((p) => p.id === id);

	// ── searches kept under a name (the owner 10.12.2026: «сохранить поиск и дать ему имя») ────────────────────────
	let views = $state<SimView[]>([]);
	const nowView = $derived({ off, outside, mode, cardMode, data: dataMode, view: ui.view, out: sc.out, cut: sc.cut });
	const current = $derived(views.find((v) => sameView(v, nowView)) ?? null);
	let viewsOpen = $state(false);
	let viewName = $state('');
	async function keepViews(next: SimView[]) {
		try {
			views = await api('/api/sim-views', { views: next });
		} catch (e) {
			problem = (e as Error).message;
		}
	}
	function applyView(v: SimView) {
		setOff(v.off);
		setOutside(v.outside);
		setMode(v.mode);
		setCardMode(v.cardMode);
		setData(v.data);
		if (v.view === 'all' || data?.people.some((p) => p.id === v.view)) ui.setView(v.view);
		save({ ...sc, out: v.out, cut: v.cut });
	}
	async function addView() {
		const n = viewName.trim();
		if (!n) return;
		await keepViews([...views, { id: '', name: n, ...nowView }]);
		viewName = '';
		toast = `${t('sim.views.saved')}: ${n}`;
	}
	const describe = (v: SimView) =>
		[
			t(`sim.data.${v.data}`),
			t(v.mode === 'whom' ? 'part.whom' : 'part.paid'),
			v.view === 'all' ? t('view.all') : (person(v.view)?.name ?? ''),
			v.off.length ? `${t('sim.views.off')}: ${v.off.length}` : '',
			v.out.length || Object.keys(v.cut).length ? t('sim.views.scen') : ''
		]
			.filter(Boolean)
			.join(' · ');
	const tint = (id: number) => {
		const p = person(id);
		return p ? colorOf(p.color)[ui.dark ? 'dark' : 'light'] : 'var(--muted)';
	};
	$effect(() => {
		if (!toast) return;
		const id = setTimeout(() => (toast = null), 4000);
		return () => clearTimeout(id);
	});
</script>

{#snippet bar(which: 'before' | 'after', label: string, total: number)}
	{@const bs = blocks(which)}
	<div class="brow">
		<span class="blabel">{label}</span>
		<span class="btrack" role="img" aria-label="{label}: {fmt(total, i18n.locale)} — {bs.filter((b) => b.amount > 0).map((b) => `${b.key === null ? t('sim.other') : name(b.key)} ${pctOf(b.amount, total)}%`).join(', ')}">
			<span class="seg" style:width="{(Math.max(0, total) / scale) * 100}%">
				{#each bs as b (b.key ?? 'rest')}
					{#if b.amount > 0}
						{@const w = (b.amount / Math.max(1, total)) * 100}
						<i style:flex-grow={b.amount} style:--c={colorOfGroup(b.key)} title="{b.key === null ? t('sim.other') : name(b.key)}: {fmt(b.amount, i18n.locale)} · {pctOf(b.amount, total)}%">{#if w * (total / scale) >= 12}<small>{pctOf(b.amount, total)}%</small>{/if}</i>
					{/if}
				{/each}
			</span>
			{#if income > 0 && !filtered}<span class="inc" class:end={income / scale > 0.75} style:left="{(income / scale) * 100}%" aria-hidden="true">{#if which === 'after'}<small>{t('sim.incomeMark')}</small>{/if}</span>{/if}
		</span>
		<span class="bsum"><Money value={total} cents="none" /></span>
	</div>
{/snippet}

{#snippet pbar(label: string, parts: { id: number; amount: number }[], total: number)}
	<div class="brow">
		<span class="blabel">{label}</span>
		<span class="btrack" role="img" aria-label="{label}: {parts.map((p) => `${person(p.id)?.name ?? ''} ${fmt(p.amount, i18n.locale)}`).join(', ')}">
			<span class="seg pseg" style:width="{(Math.max(0, total) / scale) * 100}%">
				{#each parts as p (p.id)}
					{#if p.amount > 0}
						<i style:flex-grow={p.amount} style:--c={tint(p.id)} title="{person(p.id)?.name}: {fmt(p.amount, i18n.locale)} · {pctOf(p.amount, total)}%">{#if (p.amount / scale) * 100 >= 16}<small>{shekels(p.amount)}</small>{/if}</i>
					{/if}
				{/each}
			</span>
		</span>
		<span class="bsum"><Money value={total} cents="none" /></span>
	</div>
{/snippet}

{#snippet srcIcon(s: (typeof sources)[number])}
	{#if s.card}<span class="dot" style:--c={tint(s.personId)}></span><CreditCard size={14} />{:else if s.key === 'bank'}<Landmark size={14} />{:else if s.key === 'cash'}<Banknote size={14} />{:else if s.key === 'plan'}<ClipboardList size={14} />{:else}<PenLine size={14} />{/if}
{/snippet}

<div class="head">
	<div>
		<h1>{t('sim.title')} <HelpIcon topic="sim.screen" /></h1>
		<p class="remind">{t('sim.remind')}</p>
	</div>
	<MonthNav month={ui.month} onGo={load} />
</div>
{#if problem}<p class="error" role="alert">{problem}</p>{/if}
{#if toast}<p class="toast" role="status">{toast}</p>{/if}

{#if data}
	<ViewSwitch people={data.people} />

	<!-- the owner 10.12.2026: «сохранить поиск и дать ему имя, а потом воспользоваться» -->
	<div class="srcs" role="group" aria-label={t('sim.views')}>
		<span class="slab"><Bookmark size={14} /> {t('sim.views.short')} <HelpIcon topic="sim.views" /></span>
		{#each views as v (v.id)}
			<button class="chip view" class:on={current?.id === v.id} aria-pressed={current?.id === v.id} title={describe(v)} onclick={() => applyView(v)}><bdi>{v.name}</bdi></button>
		{/each}
		<button class="chip all" onclick={() => (viewsOpen = true)}>
			{#if views.length}<Pencil size={13} /> {t('sim.views.manage')}{:else}<BookmarkPlus size={14} /> {t('sim.views.save')}{/if}
		</button>
	</div>

	<div class="srcs" role="group" aria-label={t('sim.data')}>
		<!-- the owner 10.12.2026: «играть данными: и только реальными, и только запланированными, и вместе» -->
		<span class="slab">{t('sim.data')} <HelpIcon topic="sim.data" /></span>
		<div class="seg2 inline" role="radiogroup" aria-label={t('sim.data')}>
			{#each SIM_DATA as d (d)}<button role="radio" aria-checked={dataMode === d} class:on={dataMode === d} onclick={() => setData(d)}>{t(`sim.data.${d}`)}</button>{/each}
		</div>
	</div>

	{#if sources.length > 1}
		<!-- the owner 6.12.2026: «не только по группам и категориям, но и по карточкам (хочу взять только карточку X Y)» -->
		<div class="srcs" role="group" aria-label={t('sim.src')}>
			<span class="slab">{t('sim.src')}</span>
			{#each sources as s (s.key)}
				<button class="chip" class:on={on(s.key)} aria-pressed={on(s.key)} title={person(s.personId)?.name} onclick={() => toggleSrc(s.key)}>
					{@render srcIcon(s)}<bdi>{srcLabel(s)}</bdi><span class="camt"><Money value={s.amount} cents="none" /></span>
				</button>
			{/each}
			{#if filtered}<button class="chip all" onclick={() => setOff([])}><RotateCcw size={13} /> {t('sim.src.all')}</button>{/if}
			{#if !none && sources.length > 2}<button class="chip all" onclick={() => setOff(sources.map((x) => x.key))}>{t('sim.src.clear')}</button>{/if}
		</div>
		{#if filtered && !none && outsideParts && (data.people.length ?? 0) > 1}
			<!-- the owner 10.12.2026: «включить в сумму перевод, не относящийся к расходу отфильтрованной карточки» -->
			<div class="srcs" role="group" aria-label={t('sim.outside')}>
				<button class="chip" class:on={outside} aria-pressed={outside} onclick={() => setOutside(!outside)}><Split size={14} /><bdi>{t('sim.outside')}</bdi><span class="camt"><Money value={outsideParts} cents="none" /></span></button>
				<HelpIcon topic="sim.outside" />
				{#if outside && mode === 'paid'}<span class="slab">{t('sim.outside.paid')}</span>{/if}
			</div>
		{/if}
	{/if}
	{#if bills.length}
		<!-- the owner 9.12.2026: «мне очень очень важно, чтобы реальные цифры были в симуляторе» -->
		<div class="srcs" role="group" aria-label={t('sim.cards')}>
			<span class="slab">{t('sim.cards')} <HelpIcon topic="sim.bills" /></span>
			<div class="seg2 inline" role="radiogroup" aria-label={t('sim.cards')}>
				<button role="radio" aria-checked={cardMode === 'bill'} class:on={cardMode === 'bill'} onclick={() => setCardMode('bill')}>{t('sim.cards.bill')}</button>
				<button role="radio" aria-checked={cardMode === 'records'} class:on={cardMode === 'records'} onclick={() => setCardMode('records')}>{t('sim.cards.records')}</button>
			</div>
		</div>
	{/if}

	<section class="card hero" aria-label={t('sim.scenario')}>
		<div class="seg2" role="radiogroup" aria-label={t('bal.by')}>
			<button role="radio" aria-checked={mode === 'paid'} class:on={mode === 'paid'} onclick={() => setMode('paid')}>{t('part.paid')}</button>
			<button role="radio" aria-checked={mode === 'whom'} class:on={mode === 'whom'} onclick={() => setMode('whom')}>{t('part.whom')}</button>
		</div>
		<p class="cap">{t('sim.scenario')}{dataMode !== 'fact' ? ` · ${t(`sim.data.${dataMode}`)}` : ''}{#if filtered && !none}{' · '}<bdi>{takenNames}</bdi>{/if}{#if current}{' · '}<Bookmark size={12} /> <bdi>{current.name}</bdi>{/if}</p>
		<p class="big"><Money value={res.after} cents="none" /></p>
		{#if less}<p class="was">{t('sim.was')} <Money value={res.before} cents="none" /> · <b class="up num">−<Money value={less} cents="none" /> ({pctOf(less, res.before)}%)</b></p>{/if}
		{#if gapTaken}
			<p class="was gap">{t('sim.gap.line')}: <b class="num"><Money value={gapTaken} cents="none" /></b> · <button class="link" onclick={() => (gapOpen = true)}>{t('sim.gap.why')}</button></p>
		{:else if cardMode === 'bill' && bills.length}
			<p class="was gap"><button class="link" onclick={() => (gapOpen = true)}>{t('sim.gap.same')}</button></p>
		{/if}
		{#if none}
			<p class="muted">{t('sim.src.none')}</p>
		{:else if filtered && two}
			<!-- some cards only: the income is not theirs to compare with — what each transfers is -->
			<dl class="kpi">
				{#each pay.people.filter((p) => shownIds.has(p.personId)) as p (p.personId)}
					<div><dt><span class="dot" style:--c={tint(p.personId)}></span>{person(p.personId)?.name} · {t('sim.pay.transfer')}</dt><dd><Money value={Math.max(0, p.transfer)} cents="none" />{#if p.transfer < 0}<small class="back">{t('sim.pay.gets')} <Money value={-p.transfer} cents="none" /></small>{/if}</dd></div>
				{/each}
				{#if ui.view === 'all'}<div><dt>{t('sim.pay.toCommon')}</dt><dd><Money value={pay.transfer} cents="none" /></dd></div>{/if}
			</dl>
		{:else}
			<dl class="kpi">
				<div><dt>{t('sum.income')}</dt><dd>{#if incomeOff}<s class="muted"><Money value={incomeAll} cents="none" /></s> {/if}<Money value={income} cents="none" /></dd></div>
				<div><dt>{t('bal.rest')} · {t('sim.asis')}</dt><dd class={incomeAll - res.before < 0 ? 'down' : 'up'}><Money value={incomeAll - res.before} cents="none" sign /></dd></div>
				<div><dt>{t('bal.rest')} · {t('sim.scenario')}</dt><dd class={income - res.after < 0 ? 'down' : 'up'}><Money value={income - res.after} cents="none" sign /></dd></div>
			</dl>
		{/if}
	</section>

	{#if !none && !filtered && incomeLines.length}
		<!-- the owner 10.12.2026: «расходы приходят из категорий, а доходы — из баланса. Я могу включать-выключать» -->
		<section class="card" use:foldable={'sim:incomes'} aria-label={t('sim.incomes')}>
			<h2>{t('sim.incomes')} <HelpIcon topic="sim.incomes" /></h2>
			<p class="muted sub">{t('sim.incomes.hint')}</p>
			<ul class="tlist">
				{#if incomeLines.length > 1}
					<li class="all">
						<input type="checkbox" checked={incomesOn.length === incomeLines.length} indeterminate={incomesOn.length > 0 && incomesOn.length < incomeLines.length} aria-label="{t('sim.flows.all')}: {t('sim.incomes')}" onchange={(e) => setIncomes(incomeLines.map((l) => l.id), e.currentTarget.checked)} />
						<span class="fw"><b>{t('sim.flows.all')}</b><small>{incomesOn.length} / {incomeLines.length}</small></span>
						<span class="n"><Money value={incomesOn.reduce((n, l) => n + l.amount, 0)} cents="none" /></span>
					</li>
				{/if}
				{#each incomeLines as l (l.id)}
					{@const off = incomesOff.has(l.id)}
					<li class:off>
						<input type="checkbox" checked={!off} aria-label="{t('sim.include')}: {l.label || t('sum.income')}" onchange={(e) => setIncomes([l.id], e.currentTarget.checked)} />
						<span class="fw">
							<bdi class="bidi">{l.label || t('sum.income')}</bdi>
							<small><span class="dot" style:--c={tint(l.personId)}></span>{person(l.personId)?.name}</small>
						</span>
						<span class="n">{#if off}<s><Money value={l.amount} cents="none" /></s>{:else}<Money value={l.amount} cents="none" />{/if}</span>
					</li>
				{/each}
				{#if incomeMoved}
					<li class="fixed">
						<span class="fw"><bdi>{t('sim.incomes.moved')}</bdi></span>
						<span class="n"><Money value={incomeMoved} cents="none" sign /></span>
					</li>
				{/if}
				<li class="tot">
					<span class="fw"><b>{t('sim.incomes.total')}</b></span>
					<span class="n"><b><Money value={income} cents="none" /></b></span>
				</li>
			</ul>
			<p class="muted small"><a href="/?m={ui.month}">{t('balance.title')}</a></p>
		</section>
	{/if}

	{#if !rows.length}
		{#if !none}<p class="note">{t('sum.empty')}</p>{/if}
	{:else}
		<section class="card" use:foldable={'sim:picture'} aria-label={t('sim.picture')}>
			<h2>{t('sim.picture')} <HelpIcon topic="sim.picture" /></h2>
			<div class="bars">
				{@render bar('before', t('sim.asis'), res.before)}
				{@render bar('after', t('sim.scenario'), res.after)}
			</div>
			<ul class="legend">
				{#each shownParts as p (p.key ?? 'rest')}<li><span class="sw" style:--c={colorOfGroup(p.key)}></span><bdi>{p.key === null ? t('sim.other') : name(p.key)}</bdi></li>{/each}
			</ul>
		</section>

		{#if two && (pay.paid || pay.flows.length)}
			<!-- the owner 6.12.2026: «график расходов показывает не только расходы, но и оплату, чтобы я увидел, сколько каждый должен перевести» -->
			<section class="card" use:foldable={'sim:pay'} aria-label={t('sim.pay')}>
				<h2>{t('sim.pay')} <HelpIcon topic="sim.pay" /></h2>
				<p class="muted sub">{#if filtered}{t('sim.src')}: <bdi>{takenNames}</bdi>{:else}{t('sim.src.every')}{/if}{#if changes.length} · {t('sim.pay.inScenario')}{/if}</p>
				<div class="bars">
					{@render pbar(t('part.paid'), pay.people.map((p) => ({ id: p.personId, amount: p.paid })), pay.paid)}
					{@render pbar(t('sim.pay.transfer'), pay.people.map((p) => ({ id: p.personId, amount: Math.max(0, p.transfer) })), payTransfer)}
				</div>
				<div class="ptab" role="table" aria-label={t('sim.pay')} style:--n={pay.people.length}>
					<div class="pr ph" role="row">
						<span role="columnheader"></span>
						{#each pay.people as p (p.personId)}<span role="columnheader"><span class="dot" style:--c={tint(p.personId)}></span><bdi>{person(p.personId)?.name}</bdi></span>{/each}
						<span role="columnheader">{t('frame.total')}</span>
					</div>
					<div class="pr" role="row">
						<span role="rowheader">{t('part.paid')}</span>
						{#each pay.people as p (p.personId)}<span role="cell" class="n"><Money value={p.paid} cents="none" /></span>{/each}
						<span role="cell" class="n"><Money value={pay.paid} cents="none" /></span>
					</div>
					<div class="pr" role="row">
						<span role="rowheader">{t('part.whom')}</span>
						{#each pay.people as p (p.personId)}<span role="cell" class="n">{#if p.whom}<Money value={p.whom} cents="none" sign />{:else}—{/if}</span>{/each}
						<span role="cell" class="n">—</span>
					</div>
					{#if pay.people.some((p) => p.already)}
						<div class="pr" role="row">
							<span role="rowheader">{t('sim.pay.already')}</span>
							{#each pay.people as p (p.personId)}<span role="cell" class="n">{#if p.already}<Money value={-p.already} cents="none" sign />{:else}—{/if}</span>{/each}
							<span role="cell" class="n"><Money value={-pay.people.reduce((n, p) => n + p.already, 0)} cents="none" sign /></span>
						</div>
					{/if}
					{#if pay.people.some((p) => p.reserve)}
						<div class="pr" role="row">
							<span role="rowheader">{t('sim.pay.reserve')}</span>
							{#each pay.people as p (p.personId)}<span role="cell" class="n">{#if p.reserve}<Money value={-p.reserve} cents="none" sign />{:else}—{/if}</span>{/each}
							<span role="cell" class="n"><Money value={-pay.people.reduce((n, p) => n + p.reserve, 0)} cents="none" sign /></span>
						</div>
					{/if}
					<div class="pr pt" role="row">
						<span role="rowheader">{t('sim.pay.transfer')}</span>
						{#each pay.people as p (p.personId)}<span role="cell" class="n"><Money value={p.transfer} cents="none" /></span>{/each}
						<span role="cell" class="n"><Money value={pay.transfer} cents="none" /></span>
					</div>
				</div>
				<!-- the owner 11.12.2026: «по умолчанию не должно быть помечено ни одно — ситуация исключительная… выставить сумму самому с объяснением» -->
				<h3 class="reserve-h">{t('sim.pay.reserve.mark')} <HelpIcon topic="sim.reserve" size={16} /></h3>
				<p class="muted small">{t('sim.pay.reserve.hint')}</p>
				{#if hand.length}
					<ul class="tlist">
						{#each hand as r (r.id)}
							<li>
								<span class="fw">
									<bdi class="bidi">{r.note || t('sim.pay.reserve')}</bdi>
									<small><span class="dot" style:--c={tint(r.personId)}></span>{person(r.personId)?.name}</small>
								</span>
								<span class="n"><Money value={r.amount} cents="none" /></span>
								<button class="undo" aria-label="{t('sim.reserve.edit')}: {r.note}" title={t('sim.reserve.edit')} onclick={() => editHand(r)}><Pencil size={15} /></button>
								<button class="undo" aria-label="{t('sim.reserve.del')}: {r.note}" title={t('sim.reserve.del')} onclick={() => saveHand(hand.filter((x) => x.id !== r.id))}><Trash2 size={15} /></button>
							</li>
						{/each}
					</ul>
				{/if}
				{#if draft}
					<form
						class="vadd rform"
						onsubmit={(e) => {
							e.preventDefault();
							submitHand();
						}}
					>
						<div class="seg2 rwho" role="radiogroup" aria-label={t('sim.reserve.who')}>
							{#each data.people as p (p.id)}<button type="button" role="radio" aria-checked={draft.personId === p.id} class:on={draft.personId === p.id} onclick={() => (draft!.personId = p.id)}><span class="dot" style:--c={tint(p.id)}></span>{p.name}</button>{/each}
						</div>
						<label>{t('sim.reserve.amount')} <input class="num" inputmode="decimal" autocomplete="off" placeholder="0" bind:value={draft.amount} class:bad={!!draft.amount && !(evalAmount(draft.amount)! > 0)} /></label>
						<label>{t('sim.reserve.why')} <input bind:value={draft.note} maxlength="120" placeholder={t('sim.reserve.whyPh')} /></label>
						<button disabled={!(evalAmount(draft.amount)! > 0) || !draft.note.trim()}><Save size={16} /> {t('sim.reserve.save')}</button>
						<button type="button" class="ghost" onclick={() => (draft = null)}>{t('sim.reserve.cancel')}</button>
					</form>
				{:else}
					<div class="acts"><button onclick={() => (draft = { id: null, personId: data?.people[0]?.id ?? 0, amount: '', note: '' })}><Plus size={16} /> {t('sim.reserve.add')}</button></div>
				{/if}
				{#if plusLines.length}
					{@const marked = plusLines.filter((l) => l.covers).length}
					<details class="frombal" open={marked > 0}>
						<summary>{t('sim.reserve.fromBalance')}{marked ? ` · ${t('sim.reserve.marked')}: ${marked}` : ''}</summary>
						<ul class="tlist">
							{#each plusLines as l (l.id)}
								<li class:off={!l.covers}>
									<input type="checkbox" checked={l.covers} disabled={marking === l.id} aria-label="{t('line.covers')}: {l.label || t(l.section === 'start' ? 'sec.start' : 'sec.income')}" onchange={(e) => markCovers(l.id, e.currentTarget.checked)} />
									<span class="fw">
										<bdi class="bidi">{l.label || t(l.section === 'start' ? 'sec.start' : 'sec.income')}</bdi>
										<small><span class="dot" style:--c={tint(l.personId)}></span>{person(l.personId)?.name} · {t(l.section === 'start' ? 'sec.start' : 'sec.income')}</small>
									</span>
									<span class="n"><Money value={l.amount} cents="none" /></span>
								</li>
							{/each}
						</ul>
						<p class="muted small">{t('sim.reserve.fromBalance.hint')} <a href="/?m={ui.month}">{t('balance.title')}</a></p>
					</details>
				{/if}
				{#each pay.people.filter((p) => p.transfer < 0) as p (p.personId)}
					<p class="note small">{person(p.personId)?.name}: {t('sim.pay.back')} <b class="num"><Money value={-p.transfer} cents="none" /></b></p>
				{/each}
				{#if !flowsAll.length}
					<p class="muted">{t('sim.pay.noparts')}</p>
				{/if}
			</section>
		{/if}

		{#if two && flowsAll.length}
			<!-- the owner 10.12.2026: «раздел переводы — то, что переводим мы друг другу, с галочкой включения-выключения. Или включить-отключить все» -->
			<section class="card" use:foldable={'sim:flows'} aria-label={t('sim.flows')}>
				<h2>{t('sim.flows')} <HelpIcon topic="sim.flows" /></h2>
				<p class="muted sub">{t('sim.flows.hint')}</p>
				<ul class="tlist">
					<li class="all">
						<input type="checkbox" checked={flowsOn.length === flowsAll.length} indeterminate={flowsOn.length > 0 && flowsOn.length < flowsAll.length} aria-label="{t('sim.flows.all')}: {t('sim.flows')}" onchange={(e) => setParts(flowsAll.map((f) => f.key), e.currentTarget.checked)} />
						<span class="fw"><b>{t('sim.flows.all')}</b><small>{flowsOn.length} / {flowsAll.length}</small></span>
						<span class="n"><Money value={flowsOn.reduce((n, f) => n + f.amount, 0)} cents="none" /></span>
					</li>
					{#each flowsAll as f (f.key)}
						{@const off = partsOff.has(f.key)}
						<li class:off>
							<input type="checkbox" checked={!off} aria-label="{t('sim.include')}: {f.note || name(f.categoryId)}" onchange={(e) => setParts([f.key], e.currentTarget.checked)} />
							<span class="fw">
								<bdi class="bidi">{f.note || name(f.categoryId)}</bdi>
								<small>{#if f.date}{f.date.slice(8)}.{f.date.slice(5, 7)} · {/if}<span class="dot" style:--c={tint(f.from)}></span>{person(f.from)?.name} <ArrowRight size={12} class="arr" /> <span class="dot" style:--c={tint(f.to)}></span>{person(f.to)?.name}{f.note ? ` · ${name(f.categoryId)}` : ''}{f.returned ? ` · ${t('sim.pay.already')}` : ''}{filtered && !f.inside ? ` · ${t('sim.pay.outside')}` : ''}</small>
							</span>
							<span class="n">{#if off}<s><Money value={f.amount} cents="none" /></s>{:else}<Money value={f.amount} cents="none" />{/if}</span>
						</li>
					{/each}
				</ul>
			</section>
		{/if}

		<section class="card" use:foldable={'sim:changes'} aria-label={t('sim.changes')}>
			<h2>{t('sim.changes')} <HelpIcon topic="sim.next" /></h2>
			{#if !changes.length && !sc.noPart.length && !sc.noIncome.length}
				<p class="muted">{t('sim.none')}</p>
			{:else}
				<ul class="changes">
					{#if sc.noPart.length}
						<li>
							<span>{t('sim.flows.off')}: <span class="num">{sc.noPart.length}</span></span>
							<span class="n"></span>
							<button class="undo" aria-label="{t('sim.undo')}: {t('sim.flows.off')}" title={t('sim.undo')} onclick={() => save({ ...sc, noPart: [] })}><Undo2 size={15} /></button>
						</li>
					{/if}
					{#if sc.noIncome.length}
						<li>
							<span>{t('sim.incomes.off')}: <span class="num">{sc.noIncome.length}</span></span>
							<span class="n">{#if incomeOff}−<Money value={incomeOff} cents="none" />{/if}</span>
							<button class="undo" aria-label="{t('sim.undo')}: {t('sim.incomes.off')}" title={t('sim.undo')} onclick={() => save({ ...sc, noIncome: [] })}><Undo2 size={15} /></button>
						</li>
					{/if}
					{#each changes as c (c.key)}
						<li>
							<span><bdi>{c.label}</bdi>{#if c.pct} <span class="num">−{c.pct}%</span>{/if}</span>
							<span class="n">−<Money value={c.less} cents="none" /></span>
							<button class="undo" aria-label="{t('sim.undo')}: {c.label}" title={t('sim.undo')} onclick={c.undo}><Undo2 size={15} /></button>
						</li>
					{/each}
					{#if less}<li class="tot"><span>{t('frame.total')}</span><span class="n">−<Money value={less} cents="none" /></span><span class="undo"></span></li>{/if}
				</ul>
				<div class="acts">
					<button onclick={toDiary}><NotebookPen size={16} /> {t('sim.toDiary')}</button>
					{#if res.changes.some((c) => c.kind === 'cut')}<button onclick={openPlan}><CalendarPlus size={16} /> {t('sim.toPlan')} {monthName(next)}</button>{/if}
					<button class="plain" onclick={() => save(emptyScenario())}><RotateCcw size={15} /> {t('sim.reset')}</button>
				</div>
			{/if}
		</section>

		<section class="card" use:foldable={'sim:list'} aria-label={t('sim.list')}>
			<h2>{t('sim.list')} <HelpIcon topic="sim.screen" /></h2>
			<ul class="list">
				{#each groups as g (g.id)}
					{@const ids = g.items.map((r) => r.id)}
					{@const allOut = ids.every(isOut)}
					{@const someOut = !allOut && ids.some(isOut)}
					{@const isOpen = open.includes(g.id)}
					<li class="grp" class:off={allOut}>
						<div class="row">
							<input type="checkbox" checked={!allOut} indeterminate={someOut} aria-label="{t('sim.include')}: {g.name}" onchange={(e) => setOut(ids, !e.currentTarget.checked)} />
							<button class="name" aria-expanded={isOpen} onclick={() => toggle(g.id)}><ChevronDown size={16} class={isOpen ? 'chev open' : 'chev'} /><span class="sw" style:--c={colorOfGroup(g.id)}></span><bdi class="bidi">{g.name}</bdi></button>
							<span class="amt">{#if g.after !== g.before}<s><Money value={g.before} cents="none" /></s>{/if}<Money value={g.after} cents="none" /></span>
							<span class="rank" aria-hidden="true"><i class="was" style:width="{(Math.max(0, g.before) / top) * 100}%"></i><i class="now" style:width="{(Math.max(0, g.after) / top) * 100}%"></i></span>
						</div>
						{#if isOpen}
							<ul class="items">
								{#each g.items as r (r.id)}
									{@const out = isOut(r.id)}
									{@const catOpen = openCats.includes(r.id)}
									<li class:off={out}>
										<div class="row">
											<input type="checkbox" checked={!out} aria-label="{t('sim.include')}: {name(r.id)}" onchange={(e) => setOut([r.id], !e.currentTarget.checked)} />
											<button class="name cname" aria-expanded={catOpen} aria-label="{t('sim.item.show')}: {name(r.id)}" onclick={() => toggleCat(r.id)}><ChevronDown size={14} class={catOpen ? 'chev open' : 'chev'} /><bdi class="bidi">{name(r.id)}</bdi></button>
											<span class="amt">{#if afterOf(r.id) !== r.amount}<s><Money value={r.amount} cents="none" /></s>{/if}<Money value={afterOf(r.id)} cents="none" /></span>
										</div>
										{#if catOpen}
											{@const list = catItems(r.id)}
											<ul class="exps" aria-label="{t('sim.item.show')}: {name(r.id)}">
												{#each list as x (x.it.key)}
													{@const gone = dropped.has(x.it.key)}
													<li class:off={gone}>
														<input type="checkbox" checked={!gone} aria-label="{t('sim.include')}: {itemName(x.it)}" onchange={() => toggleDrop(x.it.key)} />
														<span class="fw">
															<bdi class="bidi">{itemName(x.it)}</bdi>
															<small>{#if x.it.date}{x.it.date.slice(8)}.{x.it.date.slice(5, 7)} · {/if}<span class="dot" style:--c={tint(x.it.personId)}></span>{person(x.it.personId)?.name} · {srcText(x.it.source)}{x.outside ? ` · ${t('sim.pay.outside')}` : ''}</small>
														</span>
														<span class="n">{#if gone}<s><Money value={x.share} cents="none" /></s>{:else}<Money value={x.share} cents="none" />{/if}</span>
													</li>
												{:else}
													<li class="muted">{t('sim.item.none')}</li>
												{/each}
											</ul>
										{/if}
										{#if !out}
											<div class="cuts" role="radiogroup" aria-label="{t('sim.cut')}: {name(r.id)}">
												<span class="muted">{t('sim.cut')}</span>
												{#each CUTS as pct (pct)}
													<button role="radio" aria-checked={(sc.cut[r.id] ?? 0) === pct} class:on={(sc.cut[r.id] ?? 0) === pct} onclick={() => setCut(r.id, pct)}>{pct ? `−${pct}%` : '0'}</button>
												{/each}
											</div>
										{/if}
									</li>
								{/each}
							</ul>
						{/if}
					</li>
				{/each}
			</ul>
		</section>
	{/if}
{/if}

{#if gapOpen}
	<Sheet title={t('sim.gap.title')} sub={monthName(ui.month)} onClose={() => (gapOpen = false)}>
		<p class="muted">{t('sim.gap.hint')}</p>
		{#each bills as b (b.card)}
			{@const recs = records.filter((it) => it.source === `card:${b.card}`).reduce((n, it) => n + it.amount, 0)}
			<section class="gcard">
				<h3><span class="dot" style:--c={tint(b.personId)}></span><CreditCard size={14} /> <bdi>{`••${b.card}${b.name && !b.name.includes(b.card) ? ` ${b.name}` : ''}`}</bdi></h3>
				<dl class="gsum">
					<div><dt>{t('sim.cards.bill')}</dt><dd><Money value={b.bill} /></dd></div>
					<div><dt>{t('sim.gap.records')}</dt><dd><Money value={recs} /></dd></div>
					<div><dt>{t('bills.diff')}</dt><dd class:off={b.bill !== recs}><Money value={b.bill - recs} sign /></dd></div>
				</dl>
				{#if b.lines.length}
					<ul class="glines">
						{#each b.lines as l, i (i)}
							<li>
								<span class="fw">
									<bdi class="bidi">{l.merchant ?? t(`gap.${l.why}`)}</bdi>
									<small>{#if l.date}{l.date.slice(8)}.{l.date.slice(5, 7)} · {/if}{t(`gap.${l.why}`)}{#if l.month} {monthName(l.month)}{/if}</small>
								</span>
								<span class="n"><Money value={l.amount} sign /></span>
							</li>
						{/each}
						{#if b.lines.reduce((n, l) => n + l.amount, 0) !== b.bill - recs}
							<li><span class="fw"><bdi>{t('gap.rest')}</bdi></span><span class="n"><Money value={b.bill - recs - b.lines.reduce((n, l) => n + l.amount, 0)} sign /></span></li>
						{/if}
					</ul>
				{/if}
			</section>
		{/each}
		<p><a href="/statements">{t('sim.gap.fix')}</a></p>
	</Sheet>
{/if}

{#if viewsOpen}
	<Sheet title={t('sim.views')} sub={describe({ id: '', name: '', ...nowView })} onClose={() => (viewsOpen = false)}>
		<form
			class="vadd"
			onsubmit={(e) => {
				e.preventDefault();
				addView();
			}}
		>
			<label>{t('sim.views.name')} <input bind:value={viewName} maxlength="60" placeholder={t('sim.views.namePh')} /></label>
			<button class="primary" disabled={!viewName.trim()}><BookmarkPlus size={16} /> {t('sim.views.add')}</button>
		</form>
		{#if views.length}
			<ul class="vlist">
				{#each views as v, i (v.id)}
					<li>
						<span class="fw">
							<input class="vname" value={v.name} maxlength="60" aria-label={t('sim.views.name')} onchange={(e) => e.currentTarget.value.trim() && keepViews(views.map((x, j) => (j === i ? { ...x, name: e.currentTarget.value.trim() } : x)))} />
							<small>{describe(v)}</small>
						</span>
						<button class="icon" aria-label="{t('sim.views.replace')}: {v.name}" title={t('sim.views.replace')} disabled={current?.id === v.id} onclick={() => keepViews(views.map((x, j) => (j === i ? { ...x, ...nowView } : x)))}><Save size={16} /></button>
						<button class="icon" aria-label="{t('sim.views.delete')}: {v.name}" title={t('sim.views.delete')} onclick={() => keepViews(views.filter((_, j) => j !== i))}><Trash2 size={16} /></button>
					</li>
				{/each}
			</ul>
		{:else}
			<p class="muted">{t('sim.views.empty')}</p>
		{/if}
	</Sheet>
{/if}

{#if planning}
	<Sheet title={t('sim.plan.title')} sub={monthName(next)} onClose={() => (planning = null)}>
		<p class="muted">{t('sim.plan.hint')}</p>
		<ul class="plan">
			{#each planning as x (`${x.categoryId}:${x.personId}`)}
				<li>
					<span class="dot" style:--c={tint(x.personId)} title={person(x.personId)?.name}></span>
					<bdi class="bidi pn">{name(x.categoryId)}{#if (data?.people.length ?? 0) > 1}<small> · {person(x.personId)?.name}</small>{/if}</bdi>
					<span class="n"><span class="muted">{x.now === null ? '—' : fmt(x.now, i18n.locale)}</span> → <b><Money value={x.plan} cents="none" /></b></span>
				</li>
			{/each}
		</ul>
		{#snippet actions()}<button class="primary" disabled={busy || !planning?.length} onclick={applyPlan}>{t('sim.plan.apply')}</button>{/snippet}
	</Sheet>
{/if}

<style>
	.head {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		flex-wrap: wrap;
		gap: 8px;
		margin-bottom: 8px;
	}
	h1 {
		display: flex;
		align-items: center;
		gap: 8px;
		margin: 0;
		font-size: 26px;
	}
	.remind {
		margin: 2px 0 0;
		font-size: 13px;
		font-style: italic;
		color: var(--muted);
	}
	.card {
		margin-bottom: 12px;
		padding: 12px 14px;
		border-radius: var(--r);
		background: var(--surface);
	}
	h2 {
		display: flex;
		align-items: center;
		gap: 6px;
		margin: 0 0 10px;
		font-size: 18px;
	}
	.muted {
		color: var(--muted);
		font-size: 13px;
	}
	.error {
		color: var(--down);
	}
	.note {
		color: var(--muted);
	}
	/* the scenario's figure leads the screen */
	.hero {
		position: relative;
	}
	.seg2 {
		display: flex;
		gap: 2px;
		width: fit-content;
		margin-inline-start: auto;
		padding: 2px;
		border-radius: 10px;
		background: var(--surface-2);
	}
	.seg2 button {
		min-height: 32px;
		padding: 0 10px;
		border: none;
		border-radius: 8px;
		background: none;
		color: var(--muted);
		font-size: 13px;
		cursor: pointer;
	}
	.seg2 button.on {
		background: var(--surface);
		color: var(--text);
		font-weight: 600;
	}
	.cap {
		margin: 4px 0 0;
		font-size: 13px;
		color: var(--muted);
	}
	.big {
		margin: 0;
		font-size: 48px;
		font-weight: 700;
		line-height: 1.1;
		font-variant-numeric: normal;
	}
	.was {
		margin: 2px 0 0;
		font-size: 14px;
		color: var(--muted);
	}
	.kpi {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 8px;
		margin: 12px 0 0;
	}
	.kpi div {
		padding: 8px 10px;
		border-radius: 10px;
		background: var(--surface-2);
	}
	.kpi dt {
		display: flex;
		align-items: center;
		gap: 5px;
		font-size: 12px;
		color: var(--muted);
	}
	.kpi dd {
		margin: 2px 0 0;
		font-size: 17px;
		font-weight: 600;
	}
	/* two bars on one scale: the whole and its groups, as it was and in the scenario; the income a mark across them */
	.bars {
		display: grid;
		gap: 8px;
		--lab: 6.5em;
		--sum: 5.5em;
	}
	.brow {
		display: grid;
		grid-template-columns: var(--lab) minmax(0, 1fr) var(--sum);
		align-items: center;
		gap: 8px;
	}
	.blabel {
		font-size: 13px;
		color: var(--muted);
	}
	.btrack {
		position: relative;
		display: block;
		direction: ltr;
	}
	.seg {
		display: flex;
		gap: 2px;
		height: 28px;
		min-width: 2px;
	}
	.seg i {
		font-style: normal;
		display: flex;
		align-items: center;
		min-width: 0;
		padding-inline-start: 5px;
		border-radius: 4px;
		background: var(--c);
		overflow: hidden;
	}
	.seg small {
		font-size: 11px;
		font-weight: 600;
		color: #fff;
		white-space: nowrap;
	}
	.bsum {
		text-align: right;
		direction: ltr;
		font-weight: 600;
	}
	/* the income: a mark at its place on the same scale, across both bars */
	.inc {
		position: absolute;
		top: -4px;
		bottom: -4px;
		border-left: 2px dashed var(--text);
		pointer-events: none;
	}
	/* near the end of the scale the word stands before the mark, not past the card's edge */
	.inc.end small {
		left: auto;
		right: 4px;
	}
	.inc small {
		position: absolute;
		top: 100%;
		left: 4px;
		margin-top: 2px;
		font-size: 11px;
		color: var(--text);
		white-space: nowrap;
	}
	.legend {
		display: flex;
		flex-wrap: wrap;
		gap: 4px 14px;
		margin: 22px 0 0;
		padding: 0;
		list-style: none;
		font-size: 13px;
	}
	.legend li {
		display: flex;
		align-items: center;
		gap: 6px;
	}
	.sw {
		flex: none;
		width: 10px;
		height: 10px;
		border-radius: 3px;
		background: var(--c);
	}
	/* the sources: chips, on — filled; a phone scrolls them in one row */
	.srcs {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px;
		margin: 0 0 12px;
	}
	.slab {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		white-space: nowrap;
		font-size: 13px;
		color: var(--muted);
	}
	.seg2.inline {
		margin-inline-start: 0;
	}
	.gap {
		margin-top: 2px;
	}
	.link {
		min-height: 32px;
		padding: 0;
		border: none;
		background: none;
		color: var(--link);
		font: inherit;
		cursor: pointer;
	}
	.gcard {
		margin-top: 14px;
	}
	.gcard h3 {
		display: flex;
		align-items: center;
		gap: 6px;
		margin: 0 0 6px;
		font-size: 15px;
	}
	.gsum {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		gap: 6px;
		margin: 0 0 6px;
	}
	.gsum dt {
		font-size: 12px;
		color: var(--muted);
	}
	.gsum dd {
		margin: 0;
		font-weight: 600;
	}
	.gsum dd.off {
		color: var(--down);
	}
	.glines {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.glines li {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
		min-height: 44px;
		border-top: 1px solid var(--line);
	}
	.chip {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		min-height: 34px;
		padding: 0 10px;
		border: 1px solid var(--line);
		border-radius: 999px;
		background: none;
		color: var(--muted);
		font: inherit;
		font-size: 13px;
		white-space: nowrap;
		cursor: pointer;
	}
	.chip bdi {
		text-decoration: line-through;
	}
	.chip.on {
		border-color: var(--text);
		background: var(--surface);
		color: var(--text);
	}
	.chip.on bdi {
		text-decoration: none;
	}
	.chip :global(svg) {
		flex: none;
	}
	.camt {
		font-size: 12px;
		color: var(--muted);
		direction: ltr;
	}
	.chip.all {
		border-style: dashed;
	}
	/* a kept search is a name, not a source left out: it is never struck through */
	.chip.view bdi {
		text-decoration: none;
	}
	.chip.view.on {
		background: var(--text);
		color: var(--bg);
	}
	/* a category's expenses, one by one */
	.exps {
		margin: 0 0 6px;
		padding: 0;
		padding-inline-start: 28px;
		list-style: none;
	}
	.exps li {
		display: flex;
		align-items: center;
		gap: 8px;
		min-height: 44px;
		border-top: 1px solid var(--line);
		font-size: 14px;
	}
	.exps li .fw {
		flex: 1;
	}
	.exps li.off .fw {
		opacity: 0.55;
	}
	.exps input {
		width: 18px;
		height: 18px;
		flex: none;
	}
	.undo {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 32px;
		height: 32px;
		flex: none;
		padding: 0;
		border: none;
		border-radius: 6px;
		background: none;
		color: var(--muted);
		cursor: pointer;
	}
	button.undo:hover {
		background: var(--surface-2);
		color: var(--text);
	}
	.vadd {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-end;
		gap: 8px;
		margin-bottom: 12px;
	}
	.vadd label {
		display: flex;
		flex: 1 1 220px;
		flex-direction: column;
		gap: 4px;
		font-size: 13px;
		color: var(--muted);
	}
	.vadd input {
		min-height: 40px;
		font-size: 16px;
	}
	.vadd button {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-height: 40px;
		padding: 0 14px;
		border: none;
		border-radius: 10px;
		background: var(--text);
		color: var(--bg);
		font: inherit;
		font-weight: 600;
		cursor: pointer;
	}
	.vadd button:disabled {
		opacity: 0.4;
		cursor: default;
	}
	.vlist {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.vlist li {
		display: flex;
		align-items: center;
		gap: 6px;
		min-height: 56px;
		border-top: 1px solid var(--line);
	}
	.vlist .fw {
		flex: 1;
	}
	.vname {
		min-height: 34px;
		border: 1px solid transparent;
		border-radius: 6px;
		background: none;
		font: inherit;
		font-weight: 600;
	}
	.vname:focus,
	.vname:hover {
		border-color: var(--line);
	}
	.icon {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 40px;
		height: 40px;
		padding: 0;
		border: none;
		border-radius: 8px;
		background: none;
		color: var(--muted);
		cursor: pointer;
	}
	.icon:hover:not(:disabled) {
		background: var(--surface-2);
		color: var(--text);
	}
	.icon:disabled {
		opacity: 0.35;
		cursor: default;
	}
	.sub {
		margin: -6px 0 10px;
	}
	.back {
		display: block;
		font-size: 12px;
		font-weight: 400;
		color: var(--muted);
	}
	/* the payers' bars: a person's colour is light in the dark theme — the figure on it is dark */
	@media (prefers-color-scheme: dark) {
		.pseg small {
			color: #121316;
		}
	}
	/* who pays and who transfers: the people side by side, the figures under each other */
	.ptab {
		display: grid;
		max-width: 560px;
		margin-top: 14px;
		font-size: 14px;
	}
	.pr {
		display: grid;
		grid-template-columns: minmax(6.5em, 1.3fr) repeat(calc(var(--n) + 1), minmax(0, 1fr));
		align-items: center;
		gap: 8px;
		min-height: 34px;
		border-bottom: 1px solid var(--line);
	}
	.ph {
		min-height: 28px;
		font-size: 12px;
		color: var(--muted);
	}
	/* the figures stand to the right in both languages: so do their heads */
	.ph span {
		display: flex;
		direction: ltr;
		align-items: center;
		justify-content: flex-end;
		gap: 5px;
		min-width: 0;
	}
	.ph bdi {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.pr [role='rowheader'] {
		color: var(--muted);
	}
	.pt {
		border-bottom: none;
		font-weight: 700;
	}
	.pt [role='rowheader'] {
		color: var(--text);
	}
	.small {
		margin: 8px 0 0;
		font-size: 13px;
	}
	/* a list of switches: the parts between the two, the balance's incomes */
	.tlist {
		margin: 4px 0 0;
		padding: 0;
		max-width: 560px;
		list-style: none;
	}
	.tlist li {
		display: flex;
		align-items: center;
		gap: 10px;
		min-height: 44px;
		border-top: 1px solid var(--line);
		font-size: 14px;
	}
	.tlist li:first-child {
		border-top: none;
	}
	.tlist .fw {
		flex: 1;
	}
	.tlist li.off .fw,
	.tlist li.off .n {
		opacity: 0.55;
	}
	.reserve-h {
		display: flex;
		align-items: center;
		gap: 6px;
		margin: 18px 0 2px;
		font-size: 15px;
	}
	.rform {
		margin-top: 8px;
		max-width: 560px;
	}
	.rform .rwho {
		flex: 1 1 100%;
		margin-inline-start: 0;
	}
	.rform .rwho button {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-height: 36px;
		padding: 0 14px;
		border-radius: 8px;
		background: none;
		color: var(--muted);
		font-weight: normal;
	}
	.rform .rwho button.on {
		background: var(--surface);
		color: var(--text);
		font-weight: 600;
	}
	.rform input.bad {
		border-color: var(--down, #c0392b);
	}
	.rform .ghost {
		background: none;
		color: var(--muted);
	}
	.frombal {
		margin-top: 12px;
		max-width: 560px;
	}
	.frombal summary {
		min-height: 40px;
		display: flex;
		align-items: center;
		color: var(--link, var(--muted));
		font-size: 14px;
		cursor: pointer;
	}
	.tlist li.fixed,
	.tlist li.tot {
		padding-inline-start: 28px;
	}
	.tlist li.tot {
		border-top: 2px solid var(--line);
	}
	.tlist input {
		width: 18px;
		height: 18px;
		flex: none;
	}
	.tlist .n {
		flex: none;
	}
	.fw {
		display: flex;
		flex-direction: column;
		min-width: 0;
	}
	.fw bdi {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.fw small {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 4px;
		font-size: 12px;
		color: var(--muted);
	}
	:global([dir='rtl']) .fw :global(.arr) {
		transform: scaleX(-1);
	}
	.changes {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.changes li {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
		padding: 6px 0;
		border-bottom: 1px solid var(--line);
	}
	.changes li > span:first-child {
		flex: 1;
	}
	.changes .tot {
		border-bottom: none;
		font-weight: 700;
	}
	.n {
		direction: ltr;
		white-space: nowrap;
		text-align: right;
	}
	.acts {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		margin-top: 10px;
	}
	.acts button {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-height: 40px;
		padding: 0 14px;
		border: 1px solid var(--line);
		border-radius: 10px;
		background: var(--surface);
		cursor: pointer;
	}
	.acts .plain {
		border: none;
		color: var(--muted);
	}
	/* the groups ranked: one hue, what the scenario takes away stays as a pale trace */
	/* on a wide screen the figures stay near their names */
	.list {
		max-width: 760px;
	}
	.changes,
	.kpi {
		max-width: 760px;
	}
	.list,
	.items {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.grp {
		border-bottom: 1px solid var(--line);
	}
	.grp:last-child {
		border-bottom: none;
	}
	.row {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr) auto;
		align-items: center;
		gap: 4px 8px;
		min-height: 44px;
	}
	.row input {
		width: 20px;
		height: 20px;
		margin: 0;
	}
	.name {
		display: flex;
		align-items: center;
		gap: 6px;
		min-width: 0;
		padding: 0;
		border: none;
		background: none;
		color: var(--text);
		font: inherit;
		font-weight: 600;
		text-align: start;
		cursor: pointer;
	}
	.name bdi,
	.cname {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.name.cname {
		min-height: 40px;
		font-weight: 400;
	}
	.name.cname bdi {
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.name :global(.chev) {
		flex: none;
		color: var(--muted);
		transition: transform 0.15s;
		transform: rotate(-90deg);
	}
	:global([dir='rtl']) .name :global(.chev) {
		transform: rotate(90deg);
	}
	.name :global(.chev.open) {
		transform: none;
	}
	.amt {
		display: flex;
		gap: 6px;
		align-items: baseline;
		direction: ltr;
		white-space: nowrap;
		font-weight: 600;
	}
	.amt s {
		font-weight: 400;
		font-size: 12px;
		color: var(--muted);
	}
	.rank {
		position: relative;
		grid-column: 2 / 4;
		height: 6px;
		margin-bottom: 8px;
		direction: ltr;
	}
	.rank i {
		position: absolute;
		inset-block: 0;
		left: 0;
		border-radius: 3px;
	}
	.rank .was {
		background: var(--surface-2);
	}
	.rank .now {
		background: #2a78d6;
	}
	.off .name,
	.off .cname,
	.off > .row .amt {
		color: var(--muted);
		text-decoration: line-through;
	}
	.items {
		margin: 0 0 8px;
		padding-inline-start: 28px;
	}
	.items li {
		border-top: 1px dashed var(--line);
	}
	.items .row {
		min-height: 38px;
		font-size: 14px;
	}
	.items .amt {
		font-weight: 500;
	}
	.cuts {
		display: flex;
		align-items: center;
		gap: 4px;
		padding: 0 0 8px 28px;
	}
	:global([dir='rtl']) .cuts {
		padding: 0 28px 8px 0;
	}
	.cuts .muted {
		margin-inline-end: 4px;
		font-size: 12px;
	}
	.cuts button {
		direction: ltr;
		min-width: 44px;
		min-height: 30px;
		padding: 0 8px;
		border: 1px solid var(--line);
		border-radius: 999px;
		background: none;
		color: var(--muted);
		font-size: 12px;
		cursor: pointer;
	}
	.cuts button.on {
		border-color: var(--text);
		background: var(--text);
		color: var(--bg);
		font-weight: 600;
	}
	.plan {
		margin: 8px 0 0;
		padding: 0;
		list-style: none;
	}
	.plan li {
		display: flex;
		align-items: center;
		gap: 8px;
		min-height: 40px;
		border-bottom: 1px solid var(--line);
	}
	.dot {
		display: inline-block;
		flex: none;
		width: 8px;
		height: 8px;
		border-radius: 50%;
		background: var(--c);
	}
	.pn {
		flex: 1;
		min-width: 0;
	}
	.toast {
		position: fixed;
		inset-inline: 16px;
		bottom: calc(var(--tabbar-h) + env(safe-area-inset-bottom) + 16px);
		z-index: 40;
		max-width: 480px;
		margin: 0 auto;
		padding: 12px 16px;
		border-radius: 12px;
		background: var(--text);
		color: var(--bg);
		text-align: center;
	}
	.up {
		color: var(--up);
	}
	.down {
		color: var(--down);
	}
	@media (max-width: 480px) {
		.big {
			font-size: 40px;
		}
		.kpi {
			grid-template-columns: 1fr;
		}
		.kpi div {
			display: flex;
			justify-content: space-between;
			align-items: baseline;
		}
		/* a phone: the name and the sum over the bar, the bar the card's whole width */
		.brow {
			grid-template-columns: minmax(0, 1fr) auto;
			grid-template-areas: 'lab sum' 'bar bar';
			gap: 2px 8px;
		}
		.blabel {
			grid-area: lab;
		}
		.bsum {
			grid-area: sum;
		}
		.btrack {
			grid-area: bar;
		}
		.srcs {
			flex-wrap: nowrap;
			overflow-x: auto;
			margin-inline: -14px;
			padding-inline: 14px;
			scrollbar-width: none;
		}
	}
</style>
