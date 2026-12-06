<script lang="ts">
	import { onDestroy, onMount, tick } from 'svelte';
	import Plus from '@lucide/svelte/icons/plus';
	import Ellipsis from '@lucide/svelte/icons/ellipsis';
	import ArrowUp from '@lucide/svelte/icons/arrow-up';
	import ArrowDown from '@lucide/svelte/icons/arrow-down';
	import Archive from '@lucide/svelte/icons/archive';
	import Users from '@lucide/svelte/icons/users';
	import ReceiptText from '@lucide/svelte/icons/receipt-text';
	import Clock from '@lucide/svelte/icons/clock';
	import CalendarClock from '@lucide/svelte/icons/calendar-clock';
	import ListFilter from '@lucide/svelte/icons/list-filter';
	import LayoutTemplate from '@lucide/svelte/icons/layout-template';
	import ListChecks from '@lucide/svelte/icons/list-checks';
	import ArrowUpDown from '@lucide/svelte/icons/arrow-up-down';
	import ChevronsDownUp from '@lucide/svelte/icons/chevrons-down-up';
	import ChevronsUpDown from '@lucide/svelte/icons/chevrons-up-down';
	import CopyPlus from '@lucide/svelte/icons/copy-plus';
	import User from '@lucide/svelte/icons/user';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import GripVertical from '@lucide/svelte/icons/grip-vertical';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import Check from '@lucide/svelte/icons/check';
	import X from '@lucide/svelte/icons/x';
	import type { Tag } from '#lib/tags.js';
	import { foldStore } from '#lib/groups.js';
	import Money from '#lib/Money.svelte';
	import Comment from '#lib/Comment.svelte';
	import MarkFlag from '#lib/MarkFlag.svelte';
	import { categoryLabel, categorySubject } from '#lib/diary.js';
	import { catKey, cellKey, comments, loadComments, saveComment } from '#lib/comments.svelte.js';
	import { assignParts, familyByGroup, purposeOf, purposeSums, settle, sharedPaid, withoutParts, type Purpose, type Split } from '#lib/shared.js';
	import AmountInput from '#lib/AmountInput.svelte';
	import MonthCard from '#lib/MonthCard.svelte';
	import ExpenseSheet from '#lib/ExpenseSheet.svelte';
	import FrameSummary from '#lib/FrameSummary.svelte';
	import Table2 from '@lucide/svelte/icons/table-2';
	import ListTree from '@lucide/svelte/icons/list-tree';
	import Journal from '#lib/Journal.svelte';
	import RichText from '#lib/RichText.svelte';
	import { cleanRich } from '#lib/rich.js';
	import { termState } from '#lib/term.js';
	import { isTemplate, type Template } from '#lib/template.js';
	import { monthReview, planOf, type Expense, type MonthState } from '#lib/month.js';
	import HelpIcon from '#lib/help/HelpIcon.svelte';
	import { foldable } from '#lib/fold.js';
	import MonthNav from '#lib/MonthNav.svelte';
	import ViewSwitch from '#lib/ViewSwitch.svelte';
	import { dueIn, EVERY, frameBalance, nextDueMonth, personFrame, type Category, type Cell, type Installment, type PersonFrame, type TagCell } from '#lib/frame.js';
	import { fmt, periodOf } from '#lib/money.js';
	import MonthBalance, { type BalanceCol } from '#lib/MonthBalance.svelte';
	import RecordsSheet from '#lib/RecordsSheet.svelte';
	import { colorOf } from '#lib/palette.js';
	import { i18n, monthName, t, type Key } from '#lib/i18n.svelte.js';
	import { api, ui } from '#lib/ui.svelte.js';

	/**
	 * Stage 2 — the month's frame: each person's categories with a plan and a fact, typed as sums; what is left of
	 * every category; the frame held against the month's income, and the fact — against what the balance says is
	 * charged. One person, the other, or both with the family's total.
	 */
	interface Person {
		id: number;
		name: string;
		color: string;
	}
	interface Data {
		month: string;
		people: Person[];
		categories: Category[];
		cells: Cell[];
		money: { personId: number; income: number; received: number; passed: number; charged: number; settled: number; future: number }[];
		source: string | null;
		sourceNext: string | null;
		planMonths: string[];
		split: Split;
		tags: Tag[];
		catTags: Record<number, number[]>;
		due: { goalId: number; name: string; amount: number; personId: number; categoryId: number | null }[];
		tagCells: TagCell[];
		incomes: { id: number; personId: number; label: string; expr: string | null; amount: number | null }[];
		state: MonthState;
		prevNote: { month: string; note: string } | null;
		installments: Installment[];
		expenses: Expense[];
		templates: Template[];
	}
	let data = $state<Data | null>(null);
	let problem = $state<string | null>(null);
	let more = $state<Category | null>(null);
	/** only the categories that carry a number this month: the long tree folds to what matters */
	let onlyUsed = $state(false);
	onMount(() => {
		try {
			onlyUsed = localStorage.getItem('finances-only-used') === '1';
		} catch {
			/* ignore */
		}
	});
	// 2.12.2026: the long tree folds by group, and a row of the groups' names at the top leads straight to one
	const folds = foldStore('categories');
	let closed = $state<string[]>([]);
	onMount(() => (closed = folds.read()));
	const shut = (id: number) => closed.includes(String(id));
	function fold(id: number, to?: boolean) {
		const k = String(id);
		const close = to ?? !closed.includes(k);
		closed = close ? [...new Set([...closed, k])] : closed.filter((x) => x !== k);
		folds.write(closed);
	}
	async function jump(id: number) {
		fold(id, false);
		await tick();
		document.querySelector(`[data-grp="${id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
	}
	function toggleUsed() {
		onlyUsed = !onlyUsed;
		try {
			localStorage.setItem('finances-only-used', onlyUsed ? '1' : '0');
		} catch {
			/* ignore */
		}
	}

	const frames = $derived(data ? data.people.map((p) => personFrame(p.id, data!.categories, data!.cells)) : []);
	/**
	 * Filters right above the table (owner 3.12.2026: «показывай только семейные — и тогда я увижу только семейные
	 * расходы и контрольные суммы, исходящие из отфильтрованных»): whom a category is for, its state in the month,
	 * a tag. The table is built from the categories that pass, so the sums of its groups and its total are theirs;
	 * the cards above the table go on speaking of the whole month.
	 */
	let whomF = $state<'all' | 'family' | 'personal' | number>('all');
	let stateF = $state<'unpaid' | 'over' | null>(null);
	const filtering = $derived.by(() => whomF !== 'all' || stateF !== null || onlyTag !== null);
	const passes = (c: Category) => {
		if (c.isGroup) return true;
		const p = purpose(c);
		if (whomF === 'family' ? p !== 'family' : whomF === 'personal' ? p === 'family' : whomF !== 'all' && p !== whomF) return false;
		if (hidden(c)) return false;
		const cs = mine(c.id);
		// not paid yet: planned for the month, neither ticked nor entered; over the plan — the plan not planned included
		if (stateF === 'unpaid') return cs.some((x) => x.plan && !x.off && !x.paid && !x.fact);
		if (stateF === 'over') return cs.reduce((n, x) => n + (x.fact ?? 0) - (x.off ? 0 : (x.plan ?? 0)), 0) > 0;
		return true;
	};
	const tframes = $derived.by(() => (data && filtering ? data.people.map((p) => personFrame(p.id, data!.categories.filter(passes), data!.cells)) : frames));
	/** a person's own frame of the whole month, whatever the table is filtered by */
	const full = (id: number) => frames.find((f) => f.personId === id)!;
	const forPeople = $derived.by(() => (data?.people ?? []).filter((p) => (data?.categories ?? []).some((c) => !c.isGroup && !c.archived && purpose(c) === p.id)));
	function clearFilters() {
		whomF = 'all';
		stateF = null;
		onlyTag = null;
		if (onlyUsed) toggleUsed();
	}
	/** the filters' panel of the table's bar, and what is switched on — shown in the bar while the panel is shut */
	let filterOpen = $state(false);
	const activeChips = $derived.by(() => {
		const out: { key: string; label: string; off: () => void }[] = [];
		if (whomF !== 'all') out.push({ key: 'whom', label: whomF === 'family' ? t('filter.family') : whomF === 'personal' ? t('filter.personal') : `${t('filter.for')} ${person(whomF)?.name ?? ''}`, off: () => (whomF = 'all') });
		if (stateF) out.push({ key: 'state', label: t(stateF === 'unpaid' ? 'filter.unpaid' : 'filter.over'), off: () => (stateF = null) });
		if (onlyTag !== null) out.push({ key: 'tag', label: `#${tagName(onlyTag)}`, off: () => (onlyTag = null) });
		if (onlyUsed) out.push({ key: 'used', label: t('frame.onlyUsed'), off: toggleUsed });
		return out;
	});
	const shown = $derived(ui.view === 'all' ? tframes : tframes.filter((f) => f.personId === ui.view));
	const moneyOf = (id: number) => data?.money.find((m) => m.personId === id) ?? { income: 0, received: 0, passed: 0, charged: 0, settled: 0, future: 0 };
	const balanceOf = (f: PersonFrame) => frameBalance(f, moneyOf(f.personId).income, moneyOf(f.personId).charged);
	const person = (id: number) => data?.people.find((p) => p.id === id);
	// paid once in several months: outside its months the row is switched off — dimmed, with the month it comes next
	const off = (c: Category) => !isTemplate(ui.month) && !dueIn(c, ui.month);
	/** switched off by hand for this month: the sum stays, the month does not count it (for the one shown, or for both) */
	const planned = (catId: number) => (data?.cells ?? []).filter((c) => c.categoryId === catId && c.plan && (ui.view === 'all' || c.personId === ui.view));
	const manualOff = (catId: number) => planned(catId).length > 0 && planned(catId).every((c) => c.off);
	/**
	 * Not this month's (owner 3.12.2026: «по умолчанию скрывай категории, которые не запланированы на данный месяц… и
	 * группы, в которых из-за этого не осталось ни одной; кнопка „все категории“ покажет все»): a category paid once in
	 * several months outside its month, or one switched off for this month — unless a number of this month stands in it.
	 */
	let showAll = $state(false);
	onMount(() => {
		try {
			showAll = localStorage.getItem('finances-cats-all') === '1';
		} catch {
			/* ignore */
		}
	});
	function toggleAll() {
		showAll = !showAll;
		try {
			localStorage.setItem('finances-cats-all', showAll ? '1' : '0');
		} catch {
			/* ignore */
		}
	}
	const mine = (catId: number) => (data?.cells ?? []).filter((c) => c.categoryId === catId && (ui.view === 'all' || c.personId === ui.view));
	const notNow = (c: Category) => (off(c) && !mine(c.id).some((x) => x.plan || x.fact)) || (manualOff(c.id) && !mine(c.id).some((x) => x.fact));
	const skip = (c: Category) => !showAll && notNow(c);
	/** a group all of whose categories are not this month's goes with them */
	const skipGroup = (rows: { cat: Category }[]) => (filtering ? !rows.some((r) => !skip(r.cat)) : rows.length > 0 && rows.every((r) => skip(r.cat)));
	const notNowCount = $derived((data?.categories ?? []).filter((c) => !c.isGroup && !c.archived && notNow(c)).length);
	async function switchOff(catId: number) {
		const to = !manualOff(catId);
		for (const c of planned(catId)) {
			try {
				const { cell } = await api('/api/frame', { action: 'cell', month: ui.month, planOpen, personId: c.personId, categoryId: catId, off: to });
				if (data && cell) data.cells = [...data.cells.filter((x) => x.categoryId !== catId || x.personId !== c.personId), cell];
			} catch (e) {
				problem = (e as Error).message;
			}
		}
	}
	const shortMonth = (m: string) => new Intl.DateTimeFormat(i18n.locale, { month: 'short', timeZone: 'UTC' }).format(new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5)) - 1, 1)));
	// the tree is one for both: the row of groups shows each once and leads to the first block on the screen
	const jumpGroups = $derived((shown[0]?.groups ?? []).filter((g) => g.group && !skipGroup(g.rows)).map((g) => ({ id: g.group!.id, name: g.group!.name })));
	/**
	 * Both together (owner 2.12.2026: «если вместе — экран категорий один, а колонки для обоих, и можно разделить
	 * платёж, введя цифры для каждого; нет смысла дублировать список категорий»): the tree once, each person's plan
	 * and fact in a column of their own. On a narrow screen one of the two — plan or fact — is shown at a time.
	 */
	let val = $state<'plan' | 'fact'>('fact');
	const combined = $derived.by(() => {
		const out: { key: string; group: Category | null; plan: number[]; fact: number[]; rows: { cat: Category; cells: (PersonFrame['groups'][number]['rows'][number] | undefined)[] }[] }[] = [];
		const index = new Map<string, number>();
		tframes.forEach((f, i) =>
			f.groups.forEach((g) => {
				const key = g.group ? `g${g.group.id}` : 'loose';
				let k = index.get(key);
				if (k === undefined) {
					k = out.length;
					index.set(key, k);
					out.push({ key, group: g.group, plan: tframes.map(() => 0), fact: tframes.map(() => 0), rows: [] });
				}
				out[k].plan[i] += g.plan;
				out[k].fact[i] += g.fact;
				for (const r of g.rows) {
					let row = out[k].rows.find((x) => x.cat.id === r.cat.id);
					if (!row) out[k].rows.push((row = { cat: r.cat, cells: tframes.map(() => undefined) }));
					row.cells[i] = r;
				}
			})
		);
		return out;
	});
	const sum = (xs: number[]) => xs.reduce((n, x) => n + x, 0);
	// ── managing the tree: pick several to remove them, or turn the order on and drag (owner 2.12.2026) ─────────
	let mode = $state<'none' | 'pick' | 'sort'>('none');
	let picked = $state<number[]>([]);
	function setMode(m: 'pick' | 'sort') {
		mode = mode === m ? 'none' : m;
		picked = [];
	}
	/** a group is picked with everything that stands in it */
	function pick(c: Category) {
		const ids = c.isGroup ? [c.id, ...(data?.categories ?? []).filter((x) => x.parentId === c.id && !x.archived).map((x) => x.id)] : [c.id];
		picked = picked.includes(c.id) ? picked.filter((x) => !ids.includes(x)) : [...new Set([...picked, ...ids])];
	}
	async function removePicked() {
		if (!picked.length || !confirm(t('cat.remove.ask'))) return;
		if (await act({ action: 'remove', ids: picked })) ((picked = []), (mode = 'none'));
	}
	const catOf = (id: number) => data?.categories.find((c) => c.id === id);
	const byOrder = (a: Category, b: Category) => a.sortOrder - b.sortOrder || a.id - b.id;
	/** `over` — the group a category would be dropped into; undefined — it only changes its place among its own */
	let drag = $state<{ id: number; lastY: number; over: number | undefined; moved: boolean } | null>(null);
	function grab(e: PointerEvent, id: number) {
		e.preventDefault();
		drag = { id, lastY: e.clientY, over: undefined, moved: false };
		document.body.style.userSelect = 'none';
		window.addEventListener('pointermove', dragMove);
		window.addEventListener('pointerup', dragEnd);
		window.addEventListener('pointercancel', dragEnd);
	}
	function dragMove(e: PointerEvent) {
		const me = drag && catOf(drag.id);
		if (!drag || !data || !me) return;
		const down = e.clientY > drag.lastY;
		drag.lastY = e.clientY;
		if (e.clientY < 90) window.scrollBy(0, -14);
		else if (e.clientY > window.innerHeight - 90) window.scrollBy(0, 14);
		const el = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
		const rowEl = el?.closest<HTMLElement>('[data-row]');
		const grpEl = el?.closest<HTMLElement>('[data-grp]');
		const top = me.parentId === null;
		// what it is over: at the top level — a group or a category that stands alone; inside a group — a row
		const overEl = top ? (grpEl ?? rowEl) : rowEl;
		const target = overEl ? catOf(Number(top && grpEl ? grpEl.dataset.grp : overEl.dataset.row)) : undefined;
		const overGroup = grpEl ? Number(grpEl.dataset.grp) : undefined;
		drag.over = !top && overGroup !== undefined && overGroup !== me.parentId ? overGroup : undefined;
		if (drag.over !== undefined || !target || !overEl || target.id === me.id || target.parentId !== me.parentId) return;
		const r = overEl.getBoundingClientRect();
		if (down ? e.clientY < r.top + r.height / 2 : e.clientY > r.top + r.height / 2) return;
		const sibs = data.categories.filter((c) => c.parentId === me.parentId).sort(byOrder);
		const ids = sibs.map((c) => c.id).filter((id) => id !== me.id);
		ids.splice(ids.indexOf(target.id) + (down ? 1 : 0), 0, me.id);
		const places = sibs.map((c) => c.sortOrder).sort((a, b) => a - b);
		for (let i = 1; i < places.length; i++) if (places[i] <= places[i - 1]) places[i] = places[i - 1] + 0.001;
		const at = new Map(ids.map((id, i) => [id, places[i]]));
		data.categories = data.categories.map((c) => (at.has(c.id) ? { ...c, sortOrder: at.get(c.id)! } : c));
		drag.moved = true;
	}
	async function dragEnd() {
		window.removeEventListener('pointermove', dragMove);
		window.removeEventListener('pointerup', dragEnd);
		window.removeEventListener('pointercancel', dragEnd);
		document.body.style.userSelect = '';
		const d = drag;
		drag = null;
		const me = d && catOf(d.id);
		if (!d || !data || !me) return;
		if (d.over !== undefined) return void (await act({ action: 'category', id: me.id, parentId: d.over }));
		if (d.moved) await act({ action: 'order', ids: data.categories.filter((c) => c.parentId === me.parentId).sort(byOrder).map((c) => c.id) });
	}
	// ── what the planner did, now here (owner 3.12.2026: «пусть категории будут основным экраном планирования; в нём
	// будет всё»): the tick «paid», tags with their sums, the future expenses due this month ─────────────────────────
	const tagsOf = (c: Category) => data?.catTags[c.id] ?? [];
	const tagName = (id: number) => data?.tags.find((x) => x.id === id)?.name ?? '';
	let onlyTag = $state<number | null>(null);
	const partsOf = (catId: number) => (data?.tagCells ?? []).filter((c) => c.categoryId === catId);
	const hidden = (c: Category) => onlyTag !== null && !tagsOf(c).includes(onlyTag) && !partsOf(c.id).some((x) => x.tagId === onlyTag);
	/**
	 * What stands under a tag this month: the parts written under categories, and the whole of a category that carries
	 * the tag itself where no part of it is written
	 */
	const tagSum = (id: number) => {
		const parts = (data?.tagCells ?? []).filter((c) => c.tagId === id);
		const split = new Set(parts.map((c) => `${c.categoryId}:${c.personId}`));
		const whole = (data?.cells ?? []).filter((c) => (data?.catTags[c.categoryId] ?? []).includes(id) && !split.has(`${c.categoryId}:${c.personId}`));
		return [...parts, ...whole].reduce((n, c) => ({ plan: n.plan + (c.plan ?? 0), fact: n.fact + (c.fact ?? 0) }), { plan: 0, fact: 0 });
	};
	const usedTags = $derived((data?.tags ?? []).filter((x) => Object.values(data!.catTags).some((t) => t.includes(x.id)) || data!.tagCells.some((c) => c.tagId === x.id)));
	/**
	 * A category's month by tag (owner 3.12.2026: «для категории выбрать тег и написать для этого тега сумму… под
	 * категорией открыть подсписок… по умолчанию разбивка свёрнута»): the category keeps the whole sum, the rows under
	 * it — how much of it belongs to each tag; what the tags do not cover shows as «без тега».
	 */
	let openParts = $state<number[]>([]);
	let draftParts = $state<Record<number, string[]>>({});
	let newPart = $state('');
	const toggleParts = (id: number) => (openParts = openParts.includes(id) ? openParts.filter((x) => x !== id) : [...openParts, id]);
	const partNames = (catId: number) => [...new Set([...partsOf(catId).map((c) => tagName(c.tagId)), ...(draftParts[catId] ?? [])])].filter(Boolean);
	const partCell = (catId: number, personId: number, tag: string) => partsOf(catId).find((c) => c.personId === personId && tagName(c.tagId).toLowerCase() === tag.toLowerCase());
	async function setPart(personId: number, categoryId: number, tag: string, patch: { planExpr?: string; factExpr?: string }): Promise<string | null> {
		try {
			data = await api('/api/frame', { action: 'tagcell', month: ui.month, planOpen, personId, categoryId, tag, ...patch });
			return null;
		} catch (e) {
			return (e as Error).message;
		}
	}
	/** a tag taken out of a category's breakdown: its sums of the people shown are emptied; a tag nothing carries any more is gone */
	async function removePart(catId: number, tag: string, pids: number[]) {
		draftParts[catId] = (draftParts[catId] ?? []).filter((x) => x.toLowerCase() !== tag.toLowerCase());
		for (const pid of pids) if (partCell(catId, pid, tag)) problem = await setPart(pid, catId, tag, { planExpr: '', factExpr: '' });
	}
	function addPart(catId: number) {
		const name = newPart.trim().replace(/^#/, '');
		if (!name) return;
		draftParts[catId] = [...new Set([...(draftParts[catId] ?? []), name])];
		newPart = '';
	}
	/** of a person's number of the category, what no tag covers */
	const rest = (catId: number, personId: number, what: 'plan' | 'fact') =>
		((data?.cells ?? []).find((c) => c.categoryId === catId && c.personId === personId)?.[what] ?? 0) - partsOf(catId).filter((c) => c.personId === personId).reduce((n, c) => n + (c[what] ?? 0), 0);
	const cellsOf = (catId: number, personId?: number) => (data?.cells ?? []).filter((c) => c.categoryId === catId && (personId === undefined || c.personId === personId) && (c.plan || c.fact));
	/** paid: every planned number of the row (of the person, or of everybody when both are shown) is ticked */
	const isPaid = (catId: number, personId?: number) => {
		const cs = cellsOf(catId, personId);
		return cs.length > 0 && cs.every((c) => c.paid);
	};
	async function togglePaid(catId: number, personId?: number) {
		const to = !isPaid(catId, personId);
		for (const c of cellsOf(catId, personId)) {
			try {
				const { cell } = await api('/api/frame', { action: 'cell', month: ui.month, personId: c.personId, categoryId: catId, paid: to });
				if (data && cell) data.cells = [...data.cells.filter((x) => x.categoryId !== catId || x.personId !== c.personId), cell];
			} catch (e) {
				problem = (e as Error).message;
			}
		}
	}
	/** a future expense due this month goes into the plan of its category, for the one who saves for it */
	const dueLeft = $derived((data?.due ?? []).filter((g) => !g.categoryId || !(comments.map[cellKey(g.categoryId, g.personId, ui.month, 'plan')] ?? '').includes(g.name)));
	async function takeDue(g: Data['due'][number]) {
		if (!g.categoryId || data?.categories.find((c) => c.id === g.categoryId)?.isGroup) return void (problem = t('frame.due.nocat'));
		const cur = data?.cells.find((c) => c.categoryId === g.categoryId && c.personId === g.personId);
		const typed = [cur?.plan ? (cur.planExpr ?? String(cur.plan / 100)) : '', String(g.amount / 100)].filter(Boolean).join('+');
		const err = await setCell(g.personId, g.categoryId, { planExpr: typed });
		if (err) return void (problem = err);
		const key = cellKey(g.categoryId, g.personId, ui.month, 'plan');
		await saveComment(key, [comments.map[key], `${g.name} ${g.amount / 100}`].filter(Boolean).join('\n'));
	}
	// ── the month's incomes, by name (owner 3.12.2026: «где ввести предварительный доход месяца? не просто доход, а
	// список доходов с названиями»): the same lines the balance keeps under «Доходы» — one list, seen from both screens
	const shownPeople = $derived((data?.people ?? []).filter((p) => ui.view === 'all' || p.id === ui.view));
	const incomesOf = (id: number) => (data?.incomes ?? []).filter((l) => l.personId === id);
	async function income(body: Record<string, unknown>): Promise<string | null> {
		try {
			const r = await api('/api/lines', body);
			await load();
			if (body.action === 'add') {
				await tick();
				document.querySelector<HTMLInputElement>(`[data-income="${r.line.id}"]`)?.focus();
			}
			return null;
		} catch (e) {
			return (e as Error).message;
		}
	}
	// the plan of any month taken into this one, by choice (owner 3.12.2026: «хочу выбрать месяц, откуда взять»)
	let taking = $state(false);
	let takeFrom = $state('');
	let takeReplace = $state(false);
	async function takePlan() {
		if (!takeFrom) return;
		if (await act({ action: 'copyPlan', from: takeFrom, replace: takeReplace, ...(ui.view === 'all' ? {} : { personId: ui.view }) })) taking = false;
	}
	let tagDraft = $state('');
	let mergeInto = $state<number | ''>('');
	async function merge() {
		if (!more || mergeInto === '') return;
		if (await act({ action: 'merge', id: more.id, into: mergeInto })) ((more = null), (mergeInto = ''));
	}
	function foldAll() {
		const all = jumpGroups.map((g) => String(g.id));
		closed = all.every((k) => closed.includes(k)) ? closed.filter((k) => !all.includes(k)) : [...new Set([...closed, ...all])];
		folds.write(closed);
	}
	const tint = (p: Person | undefined) => (p ? colorOf(p.color)[ui.dark ? 'dark' : 'light'] : 'var(--muted)');
	const sign = (v: number) => (v > 0 ? 'up' : v < 0 ? 'down' : '');
	const hasPlan = (f: PersonFrame) => f.groups.some((g) => g.rows.some((r) => r.cell?.plan != null));

	// ── stage 5: the family's shared expenses and the month's settlement between the two ──
	// ── whom it is for: the family, one of the two, or whoever pays (owner 3.12.2026) ──────────────────────────
	const purpose = (c: Category) => purposeOf(c, data?.categories ?? []);
	/** what a category takes from its group while it has no answer of its own */
	const groupPurpose = (c: Category): Purpose => {
		const g = !c.isGroup && c.parentId !== null ? catOf(c.parentId) : undefined;
		return g ? purpose(g) : null;
	};
	const purposeName = (p: Purpose) => (p === 'family' ? t('whom.family') : p === null ? t('whom.payer') : (person(p)?.name ?? ''));
	/** «кто за что платит» counts the plan until the owner asks for the fact: the month is planned first */
	let whomVal = $state<'plan' | 'fact'>('plan');
	let famOpen = $state(false);
	/** the cells by whom the money was for: the parts of a payment made for someone else moved to them (6.12.2026) */
	const parted = $derived(assignParts(data?.cells ?? [], data?.expenses ?? []));
	const whom = $derived(shownPeople.map((p) => ({ p, s: purposeSums(p.id, data?.categories ?? [], parted.cells, whomVal) })));
	const whomAll = $derived(whom.reduce((n, w) => ({ family: n.family + w.s.family, own: n.own + w.s.own, other: n.other + w.s.other, total: n.total + w.s.total }), { family: 0, own: 0, other: 0, total: 0 }));
	const famGroups = $derived(familyByGroup(shownPeople.map((p) => p.id), data?.categories ?? [], parted.cells, whomVal));
	const anyPurpose = $derived((data?.categories ?? []).some((c) => !c.archived && (c.shared || c.forPersonId)));
	const pct = (part: number, of: number) => (of ? Math.round((part / of) * 100) : 0);
	async function markPicked(on: boolean) {
		if (picked.length) await act({ action: 'mark', ids: picked, shared: on });
	}
	/** a plan already stands in two equal parts (an odd agora apart) */
	const halved = (plans: number[]) => plans.length === 2 && Math.abs(plans[0] - plans[1]) <= 1;
	const hasPlanParts = (catId: number) => (data?.tagCells ?? []).some((c) => c.categoryId === catId && c.plan);
	/** something to settle between the two: the family's categories, or a part one paid for the other */
	const anyShared = $derived((data?.categories ?? []).some((c) => c.shared && !c.archived) || parted.lent.size > 0);
	const settlement = $derived.by(() => {
		if (!data || data.people.length !== 2) return null;
		const own = withoutParts(data.cells, data.expenses);
		const side = (id: number) => ({ personId: id, paid: sharedPaid(id, data!.categories, own), income: moneyOf(id).income - moneyOf(id).received, passed: moneyOf(id).settled, lent: parted.lent.get(id) ?? 0 });
		const [a, b] = data.people;
		return { ...settle(side(a.id), side(b.id), data.split), paid: [side(a.id).paid, side(b.id).paid], lent: [side(a.id).lent, side(b.id).lent] };
	});
	let customPct = $state('');
	let recorded = $state(false);
	async function setSplit(split: Split) {
		await act({ action: 'split', split });
	}
	async function record() {
		const st = settlement;
		if (!st?.debtor || st.rest <= 0) return;
		try {
			await api('/api/lines', { action: 'add', month: ui.month, personId: st.debtor, section: 'other', label: t('shared.label'), expr: String(st.rest / 100), transferTo: st.creditor, settles: true });
			recorded = true;
			await load();
		} catch (e) {
			problem = (e as Error).message;
		}
	}

	/**
	 * The month's phases (owner 2.12.2026): an approved plan is shown, not typed into, until it is opened on purpose —
	 * the opening lasts while this month stays on the screen; a closed month takes nothing at all.
	 */
	let planOpen = $state(false);
	const monthClosed = $derived(!!data?.state.closedAt);
	const approved = $derived(!!data?.state.approvedAt);
	const planLocked = $derived(monthClosed || (approved && !planOpen));
	const lockHint = $derived(monthClosed ? t('month.locked.closed') : t('month.locked.plan'));
	const review = $derived(monthReview(data?.categories ?? [], data?.cells ?? [], shownPeople.map((p) => p.id), approved));
	/** charged by the balance and not put into categories — of the people shown; null while the balance has no charges */
	const unsorted = $derived.by(() => {
		const bs = shownPeople.map((p) => balanceOf(full(p.id)));
		return bs.some((b) => b.charged) ? bs.reduce((n, b) => n + b.unsorted, 0) : null;
	});
	/**
	 * The month's balance on top: income against expenses for each one shown and for the family. «За кого» — the
	 * expenses after the parts: a part paid for the other is the other's, a part for someone outside leaves.
	 */
	const cellFact = (cs: Cell[], pid: number) => cs.filter((c) => c.personId === pid).reduce((n, c) => n + (c.fact ?? 0), 0);
	const balanceCols = $derived.by((): BalanceCol[] => {
		const raw = data?.cells ?? [];
		// income without what the other passed; the money passed between the two stands apart (a part of a tax put
		// into the common account, a settlement): it moves money from one to the other, the family's total keeps it out
		const cols = shownPeople.map((p) => {
			const m = moneyOf(p.id);
			const paid = full(p.id).fact;
			return { key: String(p.id), name: p.name, tint: tint(p), income: m.income - m.received, moved: m.received - m.passed, plan: full(p.id).plan, paid, whom: paid + cellFact(parted.cells, p.id) - cellFact(raw, p.id) };
		});
		if (cols.length < 2) return cols;
		const sum = (k: 'income' | 'plan' | 'paid' | 'whom') => cols.reduce((n, c) => n + c[k], 0);
		return [...cols, { key: 'all', name: t('view.all'), income: sum('income'), moved: 0, plan: sum('plan'), paid: sum('paid'), whom: sum('whom') }];
	});
	const shownIds = $derived(new Set(shownPeople.map((p) => p.id)));
	const outsideShown = $derived(parted.outside.filter((o) => shownIds.has(o.payerId)).reduce((n, o) => n + o.amount, 0));

	/** what a category's sum is made of — or a group's: a sheet from the bottom with its records and the typed rest */
	let recSheet = $state<{ id: number; catIds: number[]; personIds: number[]; title: string; sub: string } | null>(null);
	function openRecords(catId: number, personId?: number) {
		const c = data?.categories.find((x) => x.id === catId);
		if (!c) return;
		const catIds = c.isGroup ? (data?.categories ?? []).filter((x) => x.parentId === c.id && !x.isGroup).map((x) => x.id) : [c.id];
		const personIds = personId !== undefined ? [personId] : shownPeople.map((p) => p.id);
		const sub = [monthName(ui.month), personId !== undefined && (data?.people.length ?? 0) > 1 ? person(personId)?.name : ''].filter(Boolean).join(' · ');
		recSheet = { id: c.id, catIds, personIds, title: c.name, sub };
	}

	/** the month's last day has passed: its statements are due */
	const monthEnded = $derived.by(() => {
		const d = new Date();
		return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` > periodOf(ui.month, ui.period).to;
	});
	function showState(f: 'unpaid' | 'over') {
		stateF = f;
		document.querySelector('.bothb, .blocks')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
	}
	// ── a category's term: the day a discount or a contract ends, shown in red a month ahead (owner 3.12.2026) ──
	const ymd = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
	const termOf = (c: Category) => termState(c.termDate, ui.month, ui.period, ymd());
	const terms = $derived((data?.categories ?? []).filter((c) => !c.archived && !c.isGroup && (termOf(c) === 'near' || termOf(c) === 'over')).sort((a, b) => a.termDate!.localeCompare(b.termDate!)));
	const dayMonth = (d: string) => new Intl.DateTimeFormat(i18n.locale, { day: 'numeric', month: 'long', year: d.slice(0, 4) === ymd().slice(0, 4) ? undefined : 'numeric', timeZone: 'UTC' }).format(new Date(`${d}T00:00:00Z`));
	const planSum = (catId: number) => (data?.cells ?? []).filter((c) => c.categoryId === catId).reduce((n, c) => n + planOf(c), 0);
	const setTerm = (c: Category, patch: Record<string, unknown>) => change({ term: { date: c.termDate, what: c.termWhat, afterExpr: c.termAfterExpr, note: c.termNote, ...patch } });
	// ── the month's journal: an expense written when it happens ───────────────────────────────────────────────
	let expense = $state<Partial<Expense> | null>(null);
	let journalOnly = $state<number | null>(null);
	const shownExpenses = $derived((data?.expenses ?? []).filter((e) => ui.view === 'all' || e.personId === ui.view));
	const records = (catId: number, personId?: number) => (data?.expenses ?? []).filter((e) => e.categoryId === catId && (personId === undefined ? ui.view === 'all' || e.personId === ui.view : e.personId === personId));
	const recentCats = $derived([...new Set([...(data?.expenses ?? [])].sort((a, b) => b.id - a.id).map((e) => e.categoryId))]);
	const sheetPeople = $derived((data?.people ?? []).map((p) => ({ id: p.id, name: p.name, tint: tint(p) })));
	/** a new record's day: today in the month that runs now, the month's first day in any other */
	const expenseDay = $derived.by(() => {
		const d = new Date();
		const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
		const { from, to } = periodOf(ui.month, ui.period);
		return today >= from && today <= to ? today : from;
	});
	const newExpense = (categoryId?: number) => (expense = { ...(categoryId ? { categoryId } : {}), ...(typeof ui.view === 'number' ? { personId: ui.view } : {}) });
	async function saveExpense(body: Record<string, unknown>): Promise<string | null> {
		try {
			data = await api('/api/frame', { action: 'expense', month: ui.month, ...body });
			return null;
		} catch (e) {
			return (e as Error).message;
		}
	}
	/** how the month's categories are seen: the table to type into, or the summary to read through together */
	const FV_KEY = 'finances-frame-view';
	let frameView = $state<'table' | 'summary'>('table');
	onMount(() => {
		if (localStorage.getItem(FV_KEY) === 'summary') frameView = 'summary';
	});
	function setFrameView(v: 'table' | 'summary') {
		frameView = v;
		try {
			localStorage.setItem(FV_KEY, v);
		} catch {
			/* a private window keeps nothing */
		}
	}
	function showRecords(catId: number) {
		openRecords(catId);
	}
	function toJournal(catId: number) {
		recSheet = null;
		journalOnly = catId;
		document.getElementById('journal')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
	}
	/** a cell with records holds the whole: typed into, it shows the whole as a number, not the part without records */
	const factExpr = (catId: number, personId: number, c: Cell | null | undefined) => (records(catId, personId).length && c?.fact != null ? String(c.fact / 100) : (c?.factExpr ?? null));
	/** the plan of a cell differs from what was approved */
	const changedPlan = (c: Cell | null | undefined) => approved && (c ? planOf(c) : 0) !== (c?.plan0 ?? 0);
	const wasHint = (c: Cell | null | undefined) => (changedPlan(c) ? `${t('month.was')}: ${fmt(c?.plan0 ?? 0, i18n.locale)}` : undefined);

	/**
	 * Named benchmarks (owner 3.12.2026): a plan kept under a name. One is opened on this very screen as a month of
	 * its own — the tree, the columns, «для кого», the filters all work on it — with what belongs to a real month
	 * only (the fact, the journal, the phases, the incomes) put away. The month it was opened from is come back to.
	 */
	let tplBack = $state<string | null>(null);
	let tplSheet = $state(false);
	let tplName = $state('');
	let barH = $state(0);
	const tplMode = $derived(isTemplate(ui.month));
	const tplNow = $derived(data?.templates.find((x) => x.key === ui.month));
	const sourceName = (m: string) => data?.templates.find((x) => x.key === m)?.name ?? monthName(m);
	const realMonth = () => (tplBack && !isTemplate(tplBack) ? tplBack : ui.now);
	async function openTemplate(key: string) {
		if (!tplMode) tplBack = ui.month;
		tplSheet = false;
		mode = 'none';
		val = 'plan';
		whomVal = 'plan';
		await load(key);
	}
	async function makeTemplate() {
		try {
			const d = await api('/api/frame', { action: 'tplSave', month: ui.month, name: tplName, from: ui.month });
			if (!tplMode) tplBack = ui.month;
			data = d;
			ui.month = d.month;
			tplName = '';
			tplSheet = false;
			val = 'plan';
			whomVal = 'plan';
			problem = null;
		} catch (e) {
			problem = (e as Error).message;
		}
	}
	async function removeTemplate() {
		if (!tplNow || !confirm(`${t('tpl.delete')}: ${tplNow.name}?`)) return;
		const back = realMonth();
		try {
			data = await api('/api/frame', { action: 'tplDelete', month: back, key: ui.month });
			ui.month = back;
		} catch (e) {
			problem = (e as Error).message;
		}
	}
	// the other screens know real months only
	onDestroy(() => {
		if (isTemplate(ui.month)) ui.month = realMonth();
	});

	async function load(m = ui.month) {
		try {
			data = await api(`/api/frame?m=${m}`);
			if (m !== ui.month) ((recorded = false), (planOpen = false), (journalOnly = null));
			ui.month = m;
			problem = null;
		} catch (e) {
			problem = (e as Error).message;
		}
	}
	onMount(() => {
		load();
		loadComments();
	});

	/** an action that answers with the whole frame again */
	async function act(body: Record<string, unknown>) {
		try {
			data = await api('/api/frame', { month: ui.month, planOpen, ...body });
			problem = null;
			return true;
		} catch (e) {
			problem = (e as Error).message;
			return false;
		}
	}
	async function setCell(personId: number, categoryId: number, patch: { planExpr?: string; factExpr?: string }): Promise<string | null> {
		try {
			const { cell } = await api('/api/frame', { action: 'cell', month: ui.month, planOpen, personId, categoryId, ...patch });
			if (data) data.cells = [...data.cells.filter((c) => c.categoryId !== categoryId || c.personId !== personId), ...(cell ? [cell] : [])];
			return null;
		} catch (e) {
			return (e as Error).message;
		}
	}
	async function addCategory(personId: number, parentId: number | null, isGroup = false) {
		// a new row has no answers yet: under a filter it would be made and not seen
		clearFilters();
		const before = new Set(data?.categories.map((c) => c.id));
		if (!(await act({ action: 'category', parentId, isGroup, name: t(isGroup ? 'cat.newGroup' : 'cat.new') }))) return;
		const made = data?.categories.find((c) => !before.has(c.id));
		await tick();
		// the tree is one for both: the new row is opened in the block it was added from
		const el = made && document.querySelector<HTMLInputElement>(`[data-person="${personId}"] input[data-cat="${made.id}"]`);
		el?.focus();
		el?.select();
	}
	const rename = (c: Category, name: string) => (name.trim() && name.trim() !== c.name ? act({ action: 'category', id: c.id, name }) : load());
	async function change(patch: Record<string, unknown>) {
		if (!more) return;
		const id = more.id;
		if (await act({ action: 'category', id, ...patch })) more = patch.archived ? null : (data?.categories.find((c) => c.id === id) ?? null);
	}
	/** a category's or a group's mark «to deal with» in the month (6.12.2026): the month's mark, and one written without a month */
	const markCat = (id: number) => {
		const c = data?.categories.find((x) => x.id === id);
		return c ? markOf(c) : undefined;
	};
	const markOf = (c: Category) => ({ subjects: [categorySubject(c.id, ui.month), `category:${c.id}`], label: categoryLabel(c.name, c.parentId === null ? null : data?.categories.find((x) => x.id === c.parentId)?.name, ui.month) });
</script>

{#snippet block(f: PersonFrame)}
	{@const p = person(f.personId)}
	{@const mine = data?.categories ?? []}
	<section class="person" data-person={f.personId} style:--c={tint(p)} aria-label={p?.name} class:tpl={tplMode} style:--bar-h="{barH + 1}px" use:foldable={`cat:p${f.personId}`}>
		<header>
			<h2><span class="dot"></span>{p?.name} <HelpIcon topic="frame.income" /></h2>
		</header>

		{#if !mine.length}
			<p class="note">{t('frame.empty')}</p>
			<div class="adds">
				<button class="primary" onclick={() => act({ action: 'seed', lang: i18n.lang })}>{t('frame.starter')}</button>
				<button onclick={() => addCategory(f.personId, null, true)}><Plus size={16} /> {t('cat.addGroup')}</button>
				<button onclick={() => addCategory(f.personId, null)}><Plus size={16} /> {t('cat.add')}</button>
			</div>
		{:else}
			{#if !hasPlan(full(f.personId)) && (data?.source || data?.sourceNext)}
				<p class="note banner">{t('frame.noplan')} {#each [data.source, data.sourceNext].filter((m): m is string => !!m) as m (m)}<button onclick={() => act({ action: 'copyPlan', personId: f.personId, from: m })}>{t('frame.copy')} {monthName(m)}</button>{' '}{/each}</p>
			{/if}
			<div class="grid head">
				<span>{t('frame.cat')} <HelpIcon topic="frame.plan" size={15} /></span><span class="r">{t('frame.plan')}</span><span class="r">{t('frame.fact')} <HelpIcon topic="categories.paid" size={15} /></span><span class="r left">{t('frame.left')}</span><span class="r run">{t('frame.running')}</span><span></span>
			</div>
			{#each f.groups.filter((g) => !skipGroup(g.rows)) as g (g.group?.id ?? `loose-${g.rows[0]?.cat.id}`)}
				<div class="group" data-grp={g.group?.id} class:shut={!!g.group && shut(g.group.id)} class:dragging={!!g.group && drag?.id === g.group.id} class:target={!!g.group && drag?.over === g.group.id}>
					{#if g.group}
						{@const gr = g.group}
						<div class="grid ghead">
							<span class="ncell">
								{@render lead(gr)}
								<button class="icon chev" aria-expanded={!shut(gr.id)} aria-label={gr.name} onclick={() => fold(gr.id)}><ChevronDown size={16} /></button>
								<Comment text={comments.map[catKey(gr.id)]} onSave={(x) => saveComment(catKey(gr.id), x)}><input class="name" dir="auto" data-cat={gr.id} value={gr.name} maxlength="80" aria-label={t('cat.group')} onchange={(e) => rename(gr, e.currentTarget.value)} /></Comment>
								{@render whomMark(gr)}
								<MarkFlag {...markOf(gr)} personId={f.personId} />
							</span>
							<span class="r num"><Money value={g.plan} /></span>
							<span class="r num">{#if g.fact}<button class="sumbtn" aria-label="{t('rec.of')}: {gr.name}" title={t('rec.of')} onclick={() => openRecords(gr.id, f.personId)}><Money value={g.fact} /></button>{:else}<Money value={g.fact} />{/if}</span>
							<span class="r num left {sign(g.plan - g.fact)}">{#if g.plan || g.fact}<Money value={g.plan - g.fact} sign />{/if}</span>
							<span class="gtools">
								<button class="icon gadd" aria-label="{t('cat.add')}: {gr.name}" onclick={() => addCategory(f.personId, gr.id)}><Plus size={16} /></button>
								<button class="icon" aria-label="{t('cat.more')}: {gr.name}" onclick={() => (more = gr)}><Ellipsis size={16} /></button>
							</span>
						</div>
					{/if}
					{#each g.rows.filter((r) => !skip(r.cat) && !hidden(r.cat) && (!g.group || !shut(g.group.id)) && (!onlyUsed || r.plan || r.fact || r.cell)) as r (r.cat.id)}
						{@const kp = cellKey(r.cat.id, f.personId, ui.month, 'plan')}
						{@const kf = cellKey(r.cat.id, f.personId, ui.month, 'fact')}
						<div class="grid row" class:archived={r.cat.archived} class:off={off(r.cat) || manualOff(r.cat.id)} data-row={r.cat.id} class:dragging={drag?.id === r.cat.id}>
							<span class="ncell">
								{@render lead(r.cat)}
								{@render disc(r.cat)}
								<Comment text={comments.map[catKey(r.cat.id)]} onSave={(x) => saveComment(catKey(r.cat.id), x)}><input class="name" dir="auto" data-cat={r.cat.id} value={r.cat.name} maxlength="80" aria-label={t('frame.cat')} onchange={(e) => rename(r.cat, e.currentTarget.value)} /></Comment>
								{@render whomMark(r.cat)}
								{#if r.cat.every > 1}<span class="ev" title={t(`every.${r.cat.every}` as Key)}>1/{r.cat.every}{#if off(r.cat)} · {shortMonth(nextDueMonth(r.cat, ui.month))}{/if}</span>{/if}
								{@render marks(r.cat, f.personId)}
							</span>
							<span class="pcw" class:chg={changedPlan(r.cell)} title={wasHint(r.cell)}><Comment text={comments.map[kp]} onSave={(x) => saveComment(kp, x)}><AmountInput quiet locked={planLocked} lockedHint={lockHint} col="plan-{f.personId}" label="{t('frame.plan')}: {r.cat.name}" value={r.cell?.plan ?? null} expr={r.cell?.planExpr ?? null} onCommit={(x) => setCell(f.personId, r.cat.id, { planExpr: x })} /></Comment></span>
							<Comment text={comments.map[kf]} onSave={(x) => saveComment(kf, x)}><AmountInput locked={monthClosed} lockedHint={lockHint} col="fact-{f.personId}" label="{t('frame.fact')}: {r.cat.name}" value={r.cell?.fact ?? null} expr={factExpr(r.cat.id, f.personId, r.cell)} onCommit={(x) => setCell(f.personId, r.cat.id, { factExpr: x })} /></Comment>
							<span class="r num left {sign(r.left)}">{#if r.plan || r.fact}<Money value={r.left} sign />{/if}</span>
							<span class="r num run">{#if r.fact}<Money value={r.runningFact} />{/if}</span>
							<button class="icon" aria-label="{t('cat.more')}: {r.cat.name}" onclick={() => (more = r.cat)}><Ellipsis size={16} /></button>
						</div>
						{#if openParts.includes(r.cat.id)}{@render parts(r.cat, [f.personId], 'grid')}{/if}
					{/each}
				</div>
			{/each}
			<div class="grid total">
				<span>{filtering ? t('filter.total') : t('frame.total')}</span>
				<span class="r num"><Money value={f.plan} /></span>
				<span class="r num"><Money value={f.fact} /></span>
				<span class="r num left {sign(f.plan - f.fact)}"><Money value={f.plan - f.fact} sign /></span>
				<span class="run"></span><span></span>
			</div>
			<div class="adds">
				<button onclick={() => addCategory(f.personId, null, true)}><Plus size={16} /> {t('cat.addGroup')}</button>
				<button onclick={() => addCategory(f.personId, null)}><Plus size={16} /> {t('cat.add')}</button>
				<HelpIcon topic="categories.manage" />
			</div>
		{/if}
	</section>
{/snippet}

{#snippet whomMark(c: Category)}
	{@const p = purpose(c)}
	{#if p === 'family'}<span class="sh" title={t('cat.shared')}><Users size={13} /></span>
	{:else if p !== null}<span class="sh who" style:--c={tint(person(p))} title="{t('whom.label')}: {person(p)?.name}"><User size={13} /></span>{/if}
{/snippet}

<!-- who pays for what: for the family, for oneself, for the other — and the family's part group by group -->
{#snippet whomCard()}
	{@const other = whomAll.other !== 0}
	<section class="card whom" use:foldable={'cat:whom'}>
		<header class="wh">
			<h2><Users size={18} /> {t('whom.title')} <HelpIcon topic="categories.forwhom" /></h2>
{#if !tplMode}
							<div class="seg small" role="radiogroup" aria-label={t('whom.title')}>
				<button role="radio" aria-checked={whomVal === 'plan'} class:on={whomVal === 'plan'} onclick={() => (whomVal = 'plan')}>{t('frame.plan')}</button>
				<button role="radio" aria-checked={whomVal === 'fact'} class:on={whomVal === 'fact'} onclick={() => (whomVal = 'fact')}>{t('frame.fact')}</button>
			</div>
			{/if}
		</header>
		{#if !anyPurpose}
			<p class="note">{t('whom.hint')}</p>
		{:else}
			<table class="wt">
				<thead>
					<tr><th></th><th>{t('whom.col.family')}</th><th>{t('whom.col.own')}</th>{#if other}<th>{t('whom.col.other')}</th>{/if}<th>{t('frame.total')}</th></tr>
				</thead>
				<tbody>
					{#each whom as w (w.p.id)}
						<tr style:--c={tint(w.p)}>
							<th><span class="dot"></span>{w.p.name}</th>
							<td class="fam"><Money value={w.s.family} cents="none" /></td>
							<td><Money value={w.s.own} cents="none" /></td>
							{#if other}<td><Money value={w.s.other} cents="none" /></td>{/if}
							<td><Money value={w.s.total} cents="none" /></td>
						</tr>
					{/each}
				</tbody>
				{#if whom.length > 1}
					<tfoot>
						<tr>
							<th>{t('view.all')}</th>
							<td class="fam"><Money value={whomAll.family} cents="none" /></td>
							<td><Money value={whomAll.own} cents="none" /></td>
							{#if other}<td><Money value={whomAll.other} cents="none" /></td>{/if}
							<td><Money value={whomAll.total} cents="none" /></td>
						</tr>
					</tfoot>
				{/if}
			</table>
			{#if whom.length > 1 && whomAll.family > 0}
				<div class="share">
					<span class="muted">{t('whom.share')}</span>
					<span class="sharebar" aria-hidden="true">{#each whom as w (w.p.id)}{#if w.s.family > 0}<i style:--c={tint(w.p)} style:flex-grow={w.s.family}></i>{/if}{/each}</span>
					<span class="sharelabels">{#each whom as w (w.p.id)}<span style:--c={tint(w.p)}><span class="dot"></span>{w.p.name} <b class="num">{pct(w.s.family, whomAll.family)}%</b></span>{/each}</span>
				</div>
			{/if}
			{#if famGroups.length}
				<button class="wtoggle" aria-expanded={famOpen} onclick={() => (famOpen = !famOpen)}><ChevronDown size={16} /> {t('whom.byGroup')}</button>
				{#if famOpen}
					<table class="wt wg">
						{#if whom.length > 1}
							<thead>
								<tr><th></th>{#each whom as w (w.p.id)}<th style:--c={tint(w.p)}><span class="dot"></span>{w.p.name}</th>{/each}<th>{t('frame.total')}</th></tr>
							</thead>
						{/if}
						<tbody>
							{#each famGroups as g (g.id)}
								<tr>
									<th>{#if g.id}<button class="lnk" onclick={() => jump(g.id)}>{g.name}</button>{:else}{t('cat.nogroup')}{/if}</th>
									{#if whom.length > 1}{#each g.sums as x, i (i)}<td><Money value={x || null} cents="none" /></td>{/each}{/if}
									<td class="fam"><Money value={g.total} cents="none" /></td>
								</tr>
							{/each}
						</tbody>
					</table>
				{/if}
			{/if}
		{/if}
	</section>
{/snippet}

<!--
	One bar for everything that works on the table (owner 3.12.2026: «все операции над таблицей — в то же место, где
	кнопки быстрого перехода… и фильтры туда же, чтобы фильтровать, не возвращаясь»): the filters, picking, the order,
	folding, the plan's source — and under them the groups to jump to. It stays at the top while the table is scrolled.
-->
{#snippet tablebar()}
	{@const allShut = jumpGroups.length > 0 && jumpGroups.every((g) => closed.includes(String(g.id)))}
	<div class="tbar" bind:clientHeight={barH}>
		{#if mode === 'pick'}
			<div class="trow" role="toolbar" aria-label={t('cat.pick')}>
				<span class="tcount">{t('cat.picked')}: <b>{picked.length}</b></span>
				<button class="tbtn" disabled={!picked.length} onclick={() => markPicked(true)}><Users size={15} /> {t('whom.mark')}</button>
				<button class="tbtn" disabled={!picked.length} onclick={() => markPicked(false)}>{t('whom.unmark')}</button>
				<button class="tbtn del" disabled={!picked.length} onclick={removePicked}><Trash2 size={15} /> {t('cat.remove')}</button>
				<button class="tbtn on" onclick={() => setMode('pick')}>{t('done')}</button>
			</div>
		{:else}
			<div class="trow" role="toolbar" aria-label={t('tbar.label')}>
				<button class="tbtn" class:on={filterOpen} class:has={activeChips.length > 0} aria-expanded={filterOpen} onclick={() => (filterOpen = !filterOpen)}><ListFilter size={16} /> {t('filter.title')}{#if activeChips.length}<i>{activeChips.length}</i>{/if}</button>
				<span class="tsep" aria-hidden="true"></span>
				<button class="tbtn" onclick={() => setMode('pick')}><ListChecks size={16} /> {t('cat.pick')}</button>
				<button class="tbtn" class:on={mode === 'sort'} aria-pressed={mode === 'sort'} onclick={() => setMode('sort')}><ArrowUpDown size={16} /> {t('cat.sort')}</button>
				{#if jumpGroups.length}<button class="tbtn" onclick={foldAll}>{#if allShut}<ChevronsUpDown size={16} /> {t('fold.open')}{:else}<ChevronsDownUp size={16} /> {t('fold.close')}{/if}</button>{/if}
				{#if (data?.planMonths.length || data?.templates.some((x) => x.key !== ui.month)) && !planLocked}<button class="tbtn" onclick={() => ((takeFrom = data!.planMonths.find((m) => m < ui.month) ?? data!.planMonths[0] ?? data!.templates.find((x) => x.key !== ui.month)?.key ?? ''), (takeReplace = false), (taking = true))}><CopyPlus size={16} /> {t('frame.take')}</button>{/if}
				<button class="tbtn" class:on={tplMode} onclick={() => (tplSheet = true)}><LayoutTemplate size={16} /> {t('tpl.many')}</button>
				<HelpIcon topic="categories.edit" size={16} />
			</div>
			{#if mode === 'sort'}<p class="thint">{t('cat.sort.hint')}</p>{/if}
			{#if filterOpen}
				<div class="fpanel">
					<div class="fgroup">
						<span class="flabel">{t('whom.label')} <HelpIcon topic="categories.filter" size={15} /></span>
						<div class="fchips">
							<button class:on={whomF === 'all'} aria-pressed={whomF === 'all'} onclick={() => (whomF = 'all')}>{t('filter.all')}</button>
							<button class:on={whomF === 'family'} aria-pressed={whomF === 'family'} onclick={() => (whomF = 'family')}><Users size={13} /> {t('filter.family')}</button>
							<button class:on={whomF === 'personal'} aria-pressed={whomF === 'personal'} onclick={() => (whomF = 'personal')}>{t('filter.personal')}</button>
							{#each forPeople as p (p.id)}
								<button class:on={whomF === p.id} aria-pressed={whomF === p.id} style:--c={tint(p)} onclick={() => (whomF = p.id)}><span class="dot"></span>{t('filter.for')} {p.name}</button>
							{/each}
						</div>
					</div>
					<div class="fgroup">
						<span class="flabel">{t('filter.state')}</span>
						<div class="fchips">
							<button class:on={stateF === 'unpaid'} aria-pressed={stateF === 'unpaid'} onclick={() => (stateF = stateF === 'unpaid' ? null : 'unpaid')}>{t('filter.unpaid')}</button>
							<button class:on={stateF === 'over'} aria-pressed={stateF === 'over'} onclick={() => (stateF = stateF === 'over' ? null : 'over')}>{t('filter.over')}</button>
						</div>
					</div>
					<div class="fgroup">
						<span class="flabel">{t('filter.show')}</span>
						<div class="fchips">
							<button class:on={onlyUsed} aria-pressed={onlyUsed} onclick={toggleUsed}>{t('frame.onlyUsed')}</button>
							{#if notNowCount || showAll}<button class:on={showAll} aria-pressed={showAll} onclick={toggleAll}>{t('cat.all')}{#if notNowCount && !showAll}&nbsp;· {notNowCount}{/if}</button>{/if}
						</div>
					</div>
					{#if usedTags.length}
						<div class="fgroup">
							<span class="flabel">{t('plan.tagsLabel')} <HelpIcon topic="categories.tags" size={15} /></span>
							<div class="fchips">
								{#each usedTags as tg (tg.id)}
									{@const sm = tagSum(tg.id)}
					<button class:on={onlyTag === tg.id} onclick={() => (onlyTag = onlyTag === tg.id ? null : tg.id)}>#{tg.name} {#if sm.fact}<Money value={sm.fact} cents="none" />{:else if sm.plan}<small>{t('frame.plan')}</small> <Money value={sm.plan} cents="none" />{/if}</button>
								{/each}
							</div>
						</div>
					{/if}
					<div class="fend">
						{#if activeChips.length}<button class="reset" onclick={clearFilters}>{t('filter.reset')}</button>{/if}
						<button class="tbtn on" onclick={() => (filterOpen = false)}>{t('done')}</button>
					</div>
				</div>
			{:else if activeChips.length}
				<div class="factive">
					{#each activeChips as a (a.key)}<button class="on" onclick={a.off}>{a.label} <X size={13} /></button>{/each}
					<button class="reset" onclick={clearFilters}>{t('filter.reset')}</button>
				</div>
			{/if}
		{/if}
		{#if jumpGroups.length > 1}
			<nav class="jump" aria-label={t('frame.jump')}>
				<HelpIcon topic="frame.jump" size={16} />
				{#each jumpGroups as g (g.id)}
					<button onclick={() => jump(g.id)}>{g.name}</button>
				{/each}
			</nav>
		{/if}
	</div>
{/snippet}

{#snippet lead(c: Category)}
	{#if mode === 'sort'}
		<span class="grip" role="button" tabindex="-1" aria-label="{t('plan.drag')}: {c.name}" title={t('plan.drag')} onpointerdown={(e) => grab(e, c.id)}><GripVertical size={16} /></span>
	{:else if mode === 'pick'}
		<input type="checkbox" class="pick" checked={picked.includes(c.id)} aria-label={c.name} onchange={() => pick(c)} />
	{/if}
{/snippet}

{#snippet disc(c: Category)}
	{#if partsOf(c.id).length || openParts.includes(c.id)}
		<button class="icon pchev" class:open={openParts.includes(c.id)} aria-expanded={openParts.includes(c.id)} aria-label="{t('cat.tagsplit')}: {c.name}" title={t('cat.tagsplit')} onclick={() => toggleParts(c.id)}><ChevronDown size={14} /></button>
	{:else}
		<span class="pchev"></span>
	{/if}
{/snippet}

{#snippet marks(c: Category, personId: number | undefined)}
	{#if manualOff(c.id)}<button class="ev offb" title={t('cat.off.on')} disabled={planLocked} onclick={() => switchOff(c.id)}>{t('cat.off')}</button>{/if}
	{#each tagsOf(c) as tg (tg)}<button class="tg" onclick={() => (onlyTag = onlyTag === tg ? null : tg)}>#{tagName(tg)}</button>{/each}
	{#if c.termDate}
		{@const ts = termOf(c)}
		<button class="ev term" class:red={ts !== 'far'} title="{c.termWhat ?? t('term.title')}: {dayMonth(c.termDate)}" onclick={() => (more = c)}><Clock size={11} />{c.termDate.slice(8)}.{c.termDate.slice(5, 7)}</button>
	{/if}
	{#each [(data?.installments ?? []).filter((x) => x.categoryId === c.id && (personId === undefined || x.personId === personId))] as inst}
		{#if inst.length}
			<!-- a deal in parts expects a payment here: a part of the plan of its own, apart from the typed sum -->
			<a class="ev inst" href="/future#installments" title={inst.map((x) => `${t('inst.of')}: ${x.merchant} ${x.n}/${x.of} · ${fmt(x.amount, i18n.locale)}`).join('\n')} aria-label="{t('inst.of')}: {inst.map((x) => `${x.merchant} ${x.n}/${x.of}`).join(', ')}"><CalendarClock size={11} />{inst.length === 1 ? `${inst[0].n}/${inst[0].of}` : `×${inst.length}`} <span class="num">{fmt(Math.round(inst.reduce((n, x) => n + x.amount, 0) / 100) * 100, i18n.locale)}</span></a>
		{/if}
	{/each}
	<MarkFlag {...markOf(c)} personId={personId ?? null} />
	{#if records(c.id, personId).length}<button class="tg rec" title={t('exp.count')} aria-label="{t('exp.count')}: {c.name}" onclick={() => openRecords(c.id, personId)}><ReceiptText size={12} />{records(c.id, personId).length}</button>{/if}
	{#if cellsOf(c.id, personId).length}
		{@const done = isPaid(c.id, personId)}
		<button class="paid" class:on={done} role="checkbox" aria-checked={done} aria-label="{t('cat.paid')}: {c.name}" title={t('cat.paid')} disabled={monthClosed} onclick={() => togglePaid(c.id, personId)}>{#if done}<Check size={13} />{/if}</button>
	{/if}
{/snippet}

{#snippet parts(c: Category, pids: number[], kind: 'grid' | 'bg')}
	{@const names = partNames(c.id)}
	<div class="parts">
		{#each names as tg (tg)}
			<div class="{kind} prow">
				<span class="ncell ptag">#{tg}</span>
				{#each pids as pid (pid)}<span class={kind === 'bg' ? 'pc' : ''}><AmountInput quiet locked={planLocked} lockedHint={lockHint} col="tp-{pid}" label="{t('frame.plan')} #{tg}: {c.name}" value={partCell(c.id, pid, tg)?.plan ?? null} expr={partCell(c.id, pid, tg)?.planExpr ?? null} onCommit={(x) => setPart(pid, c.id, tg, { planExpr: x })} /></span>{/each}
				{#each pids as pid (pid)}<span class={kind === 'bg' ? 'fc' : ''}><AmountInput locked={monthClosed} lockedHint={lockHint} col="tf-{pid}" label="{t('frame.fact')} #{tg}: {c.name}" value={partCell(c.id, pid, tg)?.fact ?? null} expr={partCell(c.id, pid, tg)?.factExpr ?? null} onCommit={(x) => setPart(pid, c.id, tg, { factExpr: x })} /></span>{/each}
				{#if kind === 'bg'}<span class="r num tn">{#if pids.reduce((n, pid) => n + (partCell(c.id, pid, tg)?.[val] ?? 0), 0)}<Money value={pids.reduce((n, pid) => n + (partCell(c.id, pid, tg)?.[val] ?? 0), 0)} />{/if}</span><span class="tw"></span><button class="icon" aria-label="{t('line.delete')}: #{tg}" title={t('line.delete')} onclick={() => removePart(c.id, tg, pids)}><X size={14} /></button>{:else}<span class="left"></span><span class="run"></span><button class="icon" aria-label="{t('line.delete')}: #{tg}" title={t('line.delete')} onclick={() => removePart(c.id, tg, pids)}><X size={14} /></button>{/if}
			</div>
		{/each}
		{#if names.length && pids.some((pid) => rest(c.id, pid, 'plan') || rest(c.id, pid, 'fact'))}
			<div class="{kind} prow restrow">
				<span class="ncell ptag">{t('cat.untagged')}</span>
				{#each pids as pid (pid)}<span class="r num {kind === 'bg' ? 'pc' : ''}">{#if rest(c.id, pid, 'plan')}<Money value={rest(c.id, pid, 'plan')} />{/if}</span>{/each}
				{#each pids as pid (pid)}<span class="r num {kind === 'bg' ? 'fc' : ''}">{#if rest(c.id, pid, 'fact')}<Money value={rest(c.id, pid, 'fact')} />{/if}</span>{/each}
				{#if kind === 'bg'}<span class="tn"></span><span class="tw"></span><span></span>{:else}<span class="left"></span><span class="run"></span><span></span>{/if}
			</div>
		{/if}
		<form class="padd" onsubmit={(e) => (e.preventDefault(), addPart(c.id))}>
			<input list="cattags" bind:value={newPart} placeholder={t('cat.tag.new')} aria-label={t('cat.tag.new')} autocomplete="off" />
			<button class="icon" aria-label={t('cat.tag.new')}><Plus size={16} /></button>
			<HelpIcon topic="categories.tagsplit" size={15} />
			<datalist id="cattags">{#each data?.tags ?? [] as tg (tg.id)}<option value={tg.name}></option>{/each}</datalist>
		</form>
	</div>
{/snippet}

{#snippet both()}
	<section class="person bothb" class:showplan={val === 'plan' || tplMode} class:tpl={tplMode} style:--bar-h="{barH + 1}px" aria-label={t('view.all')} use:foldable={'cat:both'}>
		<header>
			<h2>{t('view.all')} <HelpIcon topic="frame.family" /></h2>
			<div class="seg small pf" role="radiogroup" aria-label={t('frame.plan')}>
				<button role="radio" aria-checked={val === 'plan'} class:on={val === 'plan'} onclick={() => (val = 'plan')}>{t('frame.plan')}</button>
				<button role="radio" aria-checked={val === 'fact'} class:on={val === 'fact'} onclick={() => (val = 'fact')}>{t('frame.fact')}</button>
			</div>
		</header>
		{#if !data?.categories.length}
			<p class="note">{t('frame.empty')}</p>
			<div class="adds">
				<button class="primary" onclick={() => act({ action: 'seed', lang: i18n.lang })}>{t('frame.starter')}</button>
				<button onclick={() => addCategory(frames[0].personId, null, true)}><Plus size={16} /> {t('cat.addGroup')}</button>
			</div>
		{:else}
			{#if !frames.some(hasPlan) && (data.source || data.sourceNext)}
				<p class="note banner">{t('frame.noplan')} {#each [data.source, data.sourceNext].filter((m): m is string => !!m) as m (m)}<button onclick={() => act({ action: 'copyPlan', from: m })}>{t('frame.copy')} {monthName(m)}</button>{' '}{/each}</p>
			{/if}
			<div class="bg bhead">
				<span>{t('frame.cat')}</span>
				{#each frames as f (f.personId)}<span class="r pc" style:--c={tint(person(f.personId))}><small>{t('frame.plan')}</small><span class="dot"></span>{person(f.personId)?.name}</span>{/each}
				{#each frames as f (f.personId)}<span class="r fc" style:--c={tint(person(f.personId))}><small>{t('frame.fact')}</small><span class="dot"></span>{person(f.personId)?.name}</span>{/each}
				<span class="r tn">{t('frame.total')}</span><span class="r tw">{t('frame.left')}</span><span></span>
			</div>
			{#each combined.filter((g) => !skipGroup(g.rows)) as g (g.key)}
				<div class="group" data-grp={g.group?.id} class:shut={!!g.group && shut(g.group.id)} class:dragging={!!g.group && drag?.id === g.group.id} class:target={!!g.group && drag?.over === g.group.id}>
					{#if g.group}
						{@const gr = g.group}
						<div class="bg ghead">
							<span class="ncell">
								{@render lead(gr)}
								<button class="icon chev" aria-expanded={!shut(gr.id)} aria-label={gr.name} onclick={() => fold(gr.id)}><ChevronDown size={16} /></button>
								<Comment text={comments.map[catKey(gr.id)]} onSave={(x) => saveComment(catKey(gr.id), x)}><input class="name" dir="auto" data-cat={gr.id} value={gr.name} maxlength="80" aria-label={t('cat.group')} onchange={(e) => rename(gr, e.currentTarget.value)} /></Comment>
								{@render whomMark(gr)}
								<MarkFlag {...markOf(gr)} />
							</span>
							{#each g.plan as x, i (i)}<span class="r num pc">{#if x}<Money value={x} />{/if}</span>{/each}
							{#each g.fact as x, i (i)}<span class="r num fc">{#if x}<button class="sumbtn" aria-label="{t('rec.of')}: {gr.name}" title={t('rec.of')} onclick={() => openRecords(gr.id, tframes[i].personId)}><Money value={x} /></button>{/if}</span>{/each}
							<span class="r num tn">{#if val !== 'plan' && sum(g.fact)}<button class="sumbtn" aria-label="{t('rec.of')}: {gr.name}" title={t('rec.of')} onclick={() => openRecords(gr.id)}><Money value={sum(g.fact)} /></button>{:else}<Money value={sum(val === 'plan' ? g.plan : g.fact)} />{/if}</span>
							<span class="r num tw {sign(sum(g.plan) - sum(g.fact))}">{#if sum(g.plan) || sum(g.fact)}<Money value={sum(g.plan) - sum(g.fact)} sign />{/if}</span>
							<span class="gtools">
								<button class="icon gadd" aria-label="{t('cat.add')}: {gr.name}" onclick={() => addCategory(frames[0].personId, gr.id)}><Plus size={16} /></button>
								<button class="icon" aria-label="{t('cat.more')}: {gr.name}" onclick={() => (more = gr)}><Ellipsis size={16} /></button>
							</span>
						</div>
					{/if}
					{#each g.rows.filter((r) => !skip(r.cat) && !hidden(r.cat) && (!g.group || !shut(g.group.id)) && (!onlyUsed || r.cells.some((c) => c && (c.plan || c.fact || c.cell)))) as r (r.cat.id)}
						{@const plans = r.cells.map((c) => c?.plan ?? 0)}
						{@const facts = r.cells.map((c) => c?.fact ?? 0)}
						<div class="bg row" class:archived={r.cat.archived} class:off={off(r.cat) || manualOff(r.cat.id)} data-row={r.cat.id} class:dragging={drag?.id === r.cat.id}>
							<span class="ncell">
								{@render lead(r.cat)}
								{@render disc(r.cat)}
								<Comment text={comments.map[catKey(r.cat.id)]} onSave={(x) => saveComment(catKey(r.cat.id), x)}><input class="name" dir="auto" data-cat={r.cat.id} value={r.cat.name} maxlength="80" aria-label={t('frame.cat')} onchange={(e) => rename(r.cat, e.currentTarget.value)} /></Comment>
								{@render whomMark(r.cat)}
								{#if r.cat.every > 1}<span class="ev" title={t(`every.${r.cat.every}` as Key)}>1/{r.cat.every}{#if off(r.cat)} · {shortMonth(nextDueMonth(r.cat, ui.month))}{/if}</span>{/if}
								{@render marks(r.cat, undefined)}
							</span>
							{#each frames as f, i (f.personId)}
								{@const k = cellKey(r.cat.id, f.personId, ui.month, 'plan')}
								<span class="pc" class:chg={changedPlan(r.cells[i]?.cell)} title={wasHint(r.cells[i]?.cell)}><Comment text={comments.map[k]} onSave={(x) => saveComment(k, x)}><AmountInput quiet locked={planLocked} lockedHint={lockHint} col="plan-{f.personId}" label="{t('frame.plan')}, {person(f.personId)?.name}: {r.cat.name}" value={r.cells[i]?.cell?.plan ?? null} expr={r.cells[i]?.cell?.planExpr ?? null} onCommit={(x) => setCell(f.personId, r.cat.id, { planExpr: x })} /></Comment></span>
							{/each}
							{#each frames as f, i (f.personId)}
								{@const k = cellKey(r.cat.id, f.personId, ui.month, 'fact')}
								<span class="fc"><Comment text={comments.map[k]} onSave={(x) => saveComment(k, x)}><AmountInput locked={monthClosed} lockedHint={lockHint} col="fact-{f.personId}" label="{t('frame.fact')}, {person(f.personId)?.name}: {r.cat.name}" value={r.cells[i]?.cell?.fact ?? null} expr={factExpr(r.cat.id, f.personId, r.cells[i]?.cell)} onCommit={(x) => setCell(f.personId, r.cat.id, { factExpr: x })} /></Comment></span>
							{/each}
							<span class="r num tn">{#if sum(val === 'plan' ? plans : facts)}<Money value={sum(val === 'plan' ? plans : facts)} />{/if}</span>
							<span class="r num tw {sign(sum(plans) - sum(facts))}">{#if sum(plans) || sum(facts)}<Money value={sum(plans) - sum(facts)} sign />{/if}</span>
							<span class="rtools">
								{#if frames.length === 2 && sum(plans) > 0 && !hasPlanParts(r.cat.id) && !planLocked}<button class="icon half" class:even={halved(plans)} disabled={halved(plans)} aria-label="{t('cat.half')}: {r.cat.name}" title={halved(plans) ? t('cat.half.done') : t('cat.half')} onclick={() => act({ action: 'half', categoryId: r.cat.id })}>½</button>{/if}
								<button class="icon more" aria-label="{t('cat.more')}: {r.cat.name}" onclick={() => (more = r.cat)}><Ellipsis size={16} /></button>
							</span>
						</div>
						{#if openParts.includes(r.cat.id)}{@render parts(r.cat, frames.map((f) => f.personId), 'bg')}{/if}
					{/each}
				</div>
			{/each}
			<div class="bg total">
				<span>{filtering ? t('filter.total') : t('frame.total')}</span>
				{#each tframes as f (f.personId)}<span class="r num pc"><Money value={f.plan} /></span>{/each}
				{#each tframes as f (f.personId)}<span class="r num fc"><Money value={f.fact} /></span>{/each}
				<span class="r num tn"><Money value={sum(tframes.map((f) => (val === 'plan' ? f.plan : f.fact)))} /></span>
				<span class="r num tw {sign(sum(tframes.map((f) => f.plan - f.fact)))}"><Money value={sum(tframes.map((f) => f.plan - f.fact))} sign /></span>
				<span></span>
			</div>
			<div class="adds">
				<button onclick={() => addCategory(frames[0].personId, null, true)}><Plus size={16} /> {t('cat.addGroup')}</button>
				<button onclick={() => addCategory(frames[0].personId, null)}><Plus size={16} /> {t('cat.add')}</button>
				<HelpIcon topic="categories.manage" />
			</div>
		{/if}
	</section>
{/snippet}

<div class="head">
	<div>
		<h1>{t('frame.title')} <HelpIcon topic="frame.screen" /></h1>
		<p class="remind">{t('frame.remind')}</p>
	</div>
	{#if tplMode && tplNow}
		<div class="tplhead">
			<span class="tpltag"><LayoutTemplate size={15} /> {t('tpl.one')}</span>
			<input class="tplname" aria-label={t('tpl.name')} maxlength="60" value={tplNow.name} onchange={(e) => act({ action: 'tplRename', key: ui.month, name: e.currentTarget.value })} />
			<button class="icon" aria-label={t('tpl.delete')} title={t('tpl.delete')} onclick={removeTemplate}><Trash2 size={16} /></button>
			<button class="tplback" onclick={() => load(realMonth())}>{t('tpl.back')}</button>
		</div>
	{:else}
		<MonthNav month={ui.month} onGo={load} />
	{/if}
</div>

{#if problem}<p class="error" role="alert">{problem}</p>{/if}

{#if data}
	<ViewSwitch people={data.people} />
	{#if tplMode}<p class="note tplnote">{t('tpl.hint')} <HelpIcon topic="categories.templates" size={15} /></p>{/if}
	{#if data.categories.length && !tplMode}
		<MonthBalance cols={balanceCols} charged={shownPeople.reduce((n, p) => n + moneyOf(p.id).charged, 0)} fact={shownPeople.reduce((n, p) => n + full(p.id).fact, 0)} outside={outsideShown} future={shownPeople.reduce((n, p) => n + moneyOf(p.id).future, 0)} anyParts={(data.expenses ?? []).some((e) => e.parts?.length)} />
	{/if}
	{#if data.categories.length && !tplMode}
		<MonthCard month={data.month} categories={data.categories} people={sheetPeople} onChanged={() => load()} state={data.state} {review} {planOpen} prev={data.prevNote} {unsorted} settleRest={ui.view === 'all' && settlement && anyShared ? settlement.rest : null} journal={{ n: shownExpenses.length, sum: shownExpenses.reduce((n, e) => n + e.amount, 0) }} ended={monthEnded} onAct={(action, extra) => act({ action, ...extra })} onPlanOpen={(v) => (planOpen = v)} onFilter={showState} />
	{/if}
	{#if terms.length && !tplMode}
		<section class="card terms" use:foldable={'cat:terms'}>
			<h2><Clock size={18} /> {t('term.title.many')} <HelpIcon topic="categories.term" /></h2>
			<ul>
				{#each terms as c (c.id)}
					{@const ts = termOf(c)}
					<li>
						<button class="trow" onclick={() => (more = c)}>
							<span class="tdate">{dayMonth(c.termDate!)}{#if ts === 'over'} · {t('term.over')}{/if}</span>
							<span class="tname"><bdi><b>{c.name}</b></bdi>{#if c.termWhat} — <bdi>{c.termWhat}</bdi>{/if}</span>
							{#if c.termAfter != null}<span class="tprice">{t('term.after.short')} <Money value={c.termAfter} cents="auto" />{#if planSum(c.id)} · {t('term.now')} <Money value={planSum(c.id)} cents="auto" />{/if}</span>{/if}
						</button>
						{#if c.termNote}<div class="rich tnote" dir="auto">{@html cleanRich(c.termNote)}</div>{/if}
					</li>
				{/each}
			</ul>
		</section>
	{/if}
	{#if data.categories.length}
		{#if dueLeft.length && !planLocked && !tplMode}
			<div class="strip">
				<span class="muted">{t('frame.due')} <HelpIcon topic="categories.due" size={15} /></span>
				{#each dueLeft as g (g.goalId)}
					<button style:--c={tint(person(g.personId))} onclick={() => takeDue(g)}><span class="dot"></span>{g.name} · <Money value={g.amount} cents="auto" /> <b>+</b></button>
				{/each}
			</div>
		{/if}
		{#if frameView === 'table' || tplMode}{@render tablebar()}{/if}
	{/if}
	{#if !tplMode}
	<section class="card inc" use:foldable={'cat:inc'}>
		<header>
			<h2>{t('frame.incomes')} <HelpIcon topic="frame.incomes" /></h2>
			<b><Money value={shownPeople.reduce((n, p) => n + incomesOf(p.id).reduce((k, l) => k + (l.amount ?? 0), 0), 0)} /></b>
		</header>
		{#each shownPeople as p (p.id)}
			<div class="incp" style:--c={tint(p)}>
				{#if shownPeople.length > 1}<p class="incwho"><span class="dot"></span>{p.name}</p>{/if}
				{#each incomesOf(p.id) as l (l.id)}
					<div class="irow">
						<input class="name" dir="auto" data-income={l.id} value={l.label} maxlength="80" placeholder={t('frame.income.name')} aria-label={t('frame.income.name')} onchange={(e) => income({ action: 'edit', id: l.id, label: e.currentTarget.value }).then((err) => (problem = err))} />
						<AmountInput col="inc-{p.id}" label="{t('frame.incomes')}: {l.label}" value={l.amount} expr={l.expr} onCommit={(x) => income({ action: 'edit', id: l.id, expr: x })} />
						<button class="icon" aria-label="{t('line.delete')}: {l.label}" onclick={() => income({ action: 'delete', id: l.id }).then((err) => (problem = err))}><X size={14} /></button>
					</div>
				{/each}
				<button class="addinc" onclick={() => income({ action: 'add', month: ui.month, personId: p.id, section: 'income' }).then((err) => (problem = err))}><Plus size={14} /> {t('frame.income.add')}</button>
			</div>
		{/each}
	</section>
	{/if}
	{#if data.categories.length}{@render whomCard()}{/if}
	{#if ui.view === 'all' && settlement && anyShared && !tplMode}
		{@const st = settlement}
		{@const [a, b] = data.people}
		<section class="card" id="settle" use:foldable={'cat:settle'}>
			<h2><Users size={18} /> {t('shared.title')} <HelpIcon topic="shared.settle" /></h2>
				<dl class="sum">
					<div><dt>{t('shared.total')}</dt><dd class="num">{fmt(st.total, i18n.locale)}</dd></div>
					{#each [a, b] as p, i (p.id)}
						<div class="sep"><dt><span class="dot" style:--c={tint(p)}></span> {p.name}: {t('shared.paid')}</dt><dd class="num">{fmt(st.paid[i], i18n.locale)} <small>· {t('shared.share')} {fmt(st.shares[i], i18n.locale)}</small></dd></div>
					{/each}
				</dl>
				{#each [a, b] as p, i (p.id)}
					{#if st.lent[i]}<p class="note lent"><span class="dot" style:--c={tint(p)}></span> {p.name} {t('shared.lent')} {[a, b][1 - i].name}: <b><Money value={st.lent[i]} /></b></p>{/if}
				{/each}
				<div class="splitrow">
					<div class="seg small" role="radiogroup" aria-label={t('shared.share')}>
						<button role="radio" aria-checked={data.split.mode === 'half'} class:on={data.split.mode === 'half'} onclick={() => setSplit({ mode: 'half' })}>{t('split.half')}</button>
						<button role="radio" aria-checked={data.split.mode === 'income'} class:on={data.split.mode === 'income'} onclick={() => setSplit({ mode: 'income' })}>{t('split.income')}</button>
						<button role="radio" aria-checked={data.split.mode === 'custom'} class:on={data.split.mode === 'custom'} onclick={() => ((customPct = String(st.pct)), setSplit({ mode: 'custom', pct: st.pct }))}>{t('split.custom')}</button>
					</div>
					{#if data.split.mode === 'custom'}
						<label class="pct">{a.name} <input class="num" inputmode="decimal" value={customPct || String(st.pct)} onchange={(e) => setSplit({ mode: 'custom', pct: Number(e.currentTarget.value.replace(',', '.')) })} /> %</label>
					{:else}
						<span class="note">{a.name} {st.pct}% · {b.name} {Math.round((100 - st.pct) * 10) / 10}%</span>
					{/if}
				</div>
				{#if !st.debtor}
					<p class="verdict">{t('shared.even')}</p>
				{:else}
					<p class="verdict">{t('shared.owes')}: <b>{person(st.debtor)?.name}</b> <span class="arrow">→</span> <b>{person(st.creditor!)?.name}</b> <b class="num">{fmt(st.owes, i18n.locale)}</b></p>
					{#if st.passed}<p class="note">{t('shared.passed')}: <span class="num">{fmt(st.passed, i18n.locale)}</span></p>{/if}
					{#if st.rest > 0}
						<p class="note">{t('shared.rest')}: <b class="num">{fmt(st.rest, i18n.locale)}</b></p>
						{#if recorded}<p class="note ok">{t('shared.recorded')}</p>{:else}<button class="pill" onclick={record}>{t('shared.record')}</button>{/if}
					{:else if st.rest < 0}
						<p class="note">{t('shared.back')} <span class="num">{fmt(-st.rest, i18n.locale)}</span></p>
					{/if}
				{/if}
		</section>
	{/if}
	{#if filtering && !(tframes[0]?.groups ?? []).some((g) => g.rows.some((r) => !skip(r.cat)))}<p class="note nomatch">{t('filter.none')}</p>{/if}
	{#if data.categories.length && !tplMode}
		<!-- the owner: «улучшить переходом таблицы в несколько видов просмотров… переход просмотров над таблицей» -->
		<div class="fview" role="radiogroup" aria-label={t('sum.views')}>
			<button role="radio" aria-checked={frameView === 'table'} class:on={frameView === 'table'} onclick={() => setFrameView('table')}><Table2 size={16} /> {t('sum.table')}</button>
			<button role="radio" aria-checked={frameView === 'summary'} class:on={frameView === 'summary'} onclick={() => setFrameView('summary')}><ListTree size={16} /> {t('sum.view')}</button>
		</div>
	{/if}
	{#if frameView === 'summary' && !tplMode}
		<FrameSummary month={data.month} categories={data.categories} cells={data.cells} expenses={data.expenses} people={sheetPeople.filter((p) => ui.view === 'all' || p.id === ui.view)} onRecords={showRecords} hasRecords={(id) => records(id).length > 0} />
	{:else if ui.view === 'all' && frames.length > 1}
		{@render both()}
	{:else}
		<div class="blocks">
			{#each shown as f (f.personId)}{@render block(f)}{/each}
		</div>
	{/if}
	{#if data.categories.length && !tplMode}
		<!-- the journal's choice bar stays under the table's bar -->
		<div class="jwrap" style:--bulk-top="{frameView === 'table' ? barH + 8 : 8}px">
			<Journal expenses={shownExpenses} categories={data.categories} people={sheetPeople} only={journalOnly} locked={monthClosed} onOnly={(id) => (journalOnly = id)} onEdit={(e) => (expense = e)} onAdd={() => newExpense(journalOnly ?? undefined)} recent={recentCats} onMove={(ids, categoryId) => act({ action: 'expenseMove', ids, categoryId })} />
		</div>
		<!-- room under the last block: the button that writes an expense must not cover it -->
		<div class="fabroom" aria-hidden="true"></div>
		{#if !monthClosed}<button class="fab" aria-label={t('exp.fab')} title={t('exp.fab')} onclick={() => newExpense()}><Plus size={22} /><span>{t('exp.title')}</span></button>{/if}
	{/if}
{/if}

{#if recSheet && data}
	{@const r = recSheet}
	<RecordsSheet title={r.title} sub={r.sub} catIds={r.catIds} personIds={r.personIds} categories={data.categories} cells={data.cells} expenses={data.expenses} people={sheetPeople} locked={monthClosed} onEdit={(e) => ((recSheet = null), (expense = e))} onJournal={r.catIds.length === 1 ? () => toJournal(r.id) : undefined} onClose={() => (recSheet = null)} mark={markCat(r.id)} />
{/if}
{#if expense && data}
	{#key expense}
		<ExpenseSheet entry={expense} categories={data.categories} people={sheetPeople} recent={recentCats} day={expenseDay} onSave={saveExpense} onDelete={(id) => act({ action: 'expenseDelete', id })} onClose={() => (expense = null)} />
	{/key}
{/if}

{#if tplSheet && data}
	<div class="backdrop" role="presentation" onclick={() => (tplSheet = false)}></div>
	<div class="sheet" role="dialog" aria-label={t('tpl.many')}>
		<header><b>{t('tpl.many')} <HelpIcon topic="categories.templates" size={16} /></b><button class="link" onclick={() => (tplSheet = false)}>{t('done')}</button></header>
		{#if data.templates.length}
			<ul class="tpllist">
				{#each data.templates as x (x.key)}
					<li><button class:on={x.key === ui.month} onclick={() => openTemplate(x.key)}><LayoutTemplate size={15} /> {x.name}</button></li>
				{/each}
			</ul>
		{:else}
			<p class="note">{t('tpl.none')}</p>
		{/if}
		<label class="lbl" for="tplnew">{tplMode ? t('tpl.new.copy') : t('tpl.new')}</label>
		<form class="tplnew" onsubmit={(e) => (e.preventDefault(), makeTemplate())}>
			<input id="tplnew" maxlength="60" autocomplete="off" placeholder={t('tpl.name.ph')} bind:value={tplName} />
			<button class="tbtn on" disabled={!tplName.trim()}>{t('tpl.save')}</button>
		</form>
	</div>
{/if}

{#if taking && data}
	<div class="backdrop" role="presentation" onclick={() => (taking = false)}></div>
	<div class="sheet" role="dialog" aria-label={t('frame.take')}>
		<header><b>{t('frame.take')} <HelpIcon topic="frame.take" size={16} /></b><button class="link" onclick={() => (taking = false)}>{t('cancel')}</button></header>
		<label class="lbl" for="takefrom">{t('frame.take.from')}</label>
		<select id="takefrom" bind:value={takeFrom}>
			{#if data.templates.some((x) => x.key !== ui.month)}
				<optgroup label={t('tpl.many')}>{#each data.templates.filter((x) => x.key !== ui.month) as x (x.key)}<option value={x.key}>{x.name}</option>{/each}</optgroup>
			{/if}
			{#if data.planMonths.length}
				<optgroup label={t('tpl.months')}>{#each data.planMonths as m (m)}<option value={m}>{monthName(m)}</option>{/each}</optgroup>
			{/if}
		</select>
		<label class="check"><input type="checkbox" bind:checked={takeReplace} /> {t('frame.take.replace')}</label>
		<p class="note">{takeReplace ? t('frame.take.hint.replace') : t('frame.take.hint.fill')} {ui.view === 'all' ? t('frame.take.both') : `${t('frame.take.one')} ${person(ui.view as number)?.name}.`}</p>
		<button class="primary" onclick={takePlan}>{t('frame.take.go')} {sourceName(ui.month)}</button>
	</div>
{/if}

{#if more}
	{@const c = more}
	{@const groups = (data?.categories ?? []).filter((g) => g.isGroup && !g.archived)}
	{@const twins = (data?.categories ?? []).filter((x) => x.isGroup === c.isGroup && x.id !== c.id && !x.archived)}
	<div class="backdrop" role="presentation" onclick={() => (more = null)}></div>
	<div class="sheet" role="dialog" aria-label={c.name}>
		<header><b>{c.name}</b><button class="link" onclick={() => (more = null)}>{t('done')}</button></header>
		{#if !c.isGroup}
			<label class="lbl" for="cgroup">{t('cat.group')}</label>
			<select id="cgroup" value={c.parentId ?? ''} onchange={(e) => change({ parentId: e.currentTarget.value ? Number(e.currentTarget.value) : null })}>
				<option value="">{t('cat.nogroup')}</option>
				{#each groups as g (g.id)}<option value={g.id}>{g.name}</option>{/each}
			</select>
		{/if}
		<span class="lbl">{t('whom.label')} <HelpIcon topic="categories.forwhom" size={15} /></span>
		<div class="seg whomseg" role="radiogroup" aria-label={t('whom.label')}>
			<button role="radio" aria-checked={purpose(c) === 'family'} class:on={purpose(c) === 'family'} onclick={() => change({ forWhom: 'family' })}><Users size={14} /> {t('whom.family')}</button>
			{#each data?.people ?? [] as p (p.id)}
				<button role="radio" aria-checked={purpose(c) === p.id} class:on={purpose(c) === p.id} style:--c={tint(p)} onclick={() => change({ forWhom: p.id })}><span class="dot"></span>{p.name}</button>
			{/each}
			<button role="radio" aria-checked={purpose(c) === null} class:on={purpose(c) === null} onclick={() => change({ forWhom: 'payer' })}>{t('whom.payer')}</button>
		</div>
		{#if c.isGroup}
			<p class="note">{t('whom.groupHint')}</p>
		{:else if !c.shared && c.forPersonId == null && groupPurpose(c) !== null}
			<p class="note">{t('whom.fromGroup')}: {purposeName(groupPurpose(c))}</p>
		{/if}
		<label class="lbl" for="ccomment">{t('comment.title')}</label>
		<textarea id="ccomment" rows="2" maxlength="2000" placeholder={t('cat.comment.ph')} value={comments.map[catKey(c.id)] ?? ''} onchange={(e) => saveComment(catKey(c.id), e.currentTarget.value)}></textarea>
		{#if !c.isGroup}
			<span class="lbl">{t('term.title')} <HelpIcon topic="categories.term" size={15} /></span>
			<div class="termrow">
				<input type="date" aria-label={t('term.date')} value={c.termDate ?? ''} onchange={(e) => setTerm(c, { date: e.currentTarget.value })} />
				<input aria-label={t('term.what')} placeholder={t('term.what.ph')} maxlength="120" autocomplete="off" value={c.termWhat ?? ''} disabled={!c.termDate} onchange={(e) => setTerm(c, { what: e.currentTarget.value })} />
			</div>
			{#if c.termDate}
				<label class="lbl" for="tafter">{t('term.after')}</label>
				<input id="tafter" class="num" inputmode="decimal" autocomplete="off" placeholder="—" value={c.termAfterExpr ?? ''} onchange={(e) => setTerm(c, { afterExpr: e.currentTarget.value })} />
				<RichText label={t('term.note')} placeholder={t('term.note.ph')} value={c.termNote} onChange={(html) => setTerm(c, { note: html })} />
				<button class="pill" onclick={() => change({ term: null })}>{t('term.clear')}</button>
			{/if}
			<button class="pill" onclick={() => (openParts.includes(c.id) || toggleParts(c.id), (more = null))}>{t('cat.tagsplit')}</button>
			<label class="lbl" for="ctags">{t('plan.tagsLabel')}</label>
			<input id="ctags" list="cattags" autocomplete="off" placeholder={t('plan.tagAdd')} value={tagsOf(c).map(tagName).join(' ')} onchange={(e) => change({ tags: e.currentTarget.value.split(/[\s,]+/).map((x) => x.replace(/^#/, '')).filter(Boolean) })} />
			<datalist id="cattags">{#each data?.tags ?? [] as tg (tg.id)}<option value={tg.name}></option>{/each}</datalist>
			{#if (data?.people.length ?? 0) > 1 && cellsOf(c.id).some((x) => x.plan) && !planLocked}
				<button class="pill" onclick={() => act({ action: 'half', categoryId: c.id })}>{t('cat.half')}</button>
			{/if}
			{#if !monthClosed && !tplMode}<button class="pill" onclick={() => (newExpense(c.id), (more = null))}><ReceiptText size={15} /> {t('exp.fab')}</button>{/if}
			{#if planned(c.id).length && !planLocked}
				<button class="pill" onclick={() => switchOff(c.id)}>{manualOff(c.id) ? t('cat.off.on') : t('cat.off.do')}</button>
				<p class="note">{t('cat.off.hint')}</p>
			{/if}
			{#if !tplMode}
			<label class="lbl" for="cevery">{t('cat.every')} <HelpIcon topic="categories.every" size={15} /></label>
			<select id="cevery" value={c.every} onchange={(e) => change({ every: Number(e.currentTarget.value), anchor: ui.month })}>
				{#each EVERY as n (n)}<option value={n}>{t(`every.${n}` as Key)}</option>{/each}
			</select>
			{#if c.every > 1}
				<p class="note">
					{#if dueIn(c, ui.month)}{t('cat.every.due')} {monthName(ui.month)}.{:else}{t('cat.every.next')} {monthName(nextDueMonth(c, ui.month))}. <button class="lnk" onclick={() => change({ anchor: ui.month })}>{t('cat.every.here')} {monthName(ui.month)}</button>{/if}
				</p>
			{/if}
			{/if}
		{/if}
		{#if twins.length}
			<label class="lbl" for="cmerge">{t('cat.merge')} <HelpIcon topic="categories.merge" size={15} /></label>
			<div class="mergerow">
				<select id="cmerge" bind:value={mergeInto}>
					<option value="">{t('cat.merge.pick')}</option>
					{#each twins as x (x.id)}<option value={x.id}>{x.parentId ? `${groups.find((g) => g.id === x.parentId)?.name ?? ''} › ` : ''}{x.name}</option>{/each}
				</select>
				<button class="pill" disabled={mergeInto === ''} onclick={merge}>{t('cat.merge.go')}</button>
			</div>
			{#if mergeInto !== ''}<p class="note">{t('cat.merge.hint')}</p>{/if}
		{/if}
		<div class="seg">
			<button onclick={() => change({ move: 'up' })}><ArrowUp size={16} /> {t('cat.up')}</button>
			<button onclick={() => change({ move: 'down' })}><ArrowDown size={16} /> {t('cat.down')}</button>
		</div>
		<button class="quiet" onclick={() => change({ archived: true })}><Archive size={16} /> {t('cat.archive')}</button>
		<p class="note">{t('cat.archive.hint')}</p>
	</div>
{/if}

<style>
	.inc {
		max-width: 600px;
		box-sizing: border-box;
	}
	.inc > header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
	}
	.inc h2 {
		margin: 0;
	}
	.incwho {
		display: flex;
		align-items: center;
		gap: 6px;
		margin: 8px 0 2px;
		font-size: 13px;
		font-weight: 600;
	}
	.irow {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 7em 26px;
		align-items: center;
		gap: 4px;
	}
	.addinc {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		min-height: 32px;
		padding: 0 4px;
		border: none;
		background: none;
		color: var(--muted);
		font-size: 13px;
		cursor: pointer;
	}
	/* a category's month by tag: paler rows under the category, in the same columns */
	.parts {
		margin: 0 0 6px;
		padding-inline-start: 14px;
		border-inline-start: 2px solid var(--line);
	}
	.ptag {
		padding-inline-start: 6px;
		font-size: 13px;
		color: var(--muted);
	}
	.restrow {
		font-size: 13px;
		color: var(--muted);
	}
	.padd {
		display: flex;
		align-items: center;
		gap: 6px;
		padding: 2px 0 4px;
	}
	.padd input {
		width: 9em;
		min-height: 32px;
		padding: 0 8px;
		border: 1px dashed var(--line);
		border-radius: 8px;
		background: none;
		font-size: 13px;
	}
	/* the arrow of a category that is broken down by tag; a row without a breakdown keeps the same place empty */
	.pchev {
		flex: none;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 18px;
		min-width: 18px;
		height: 28px;
		padding: 0;
		color: var(--muted);
	}
	button.pchev :global(svg) {
		transition: transform 0.15s;
		transform: rotate(-90deg);
	}
	:global([dir='rtl']) button.pchev :global(svg) {
		transform: rotate(90deg);
	}
	button.pchev.open :global(svg),
	:global([dir='rtl']) button.pchev.open :global(svg) {
		transform: none;
	}
	.strip small {
		color: var(--muted);
	}
	.strip {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px;
		margin: 0 0 10px;
		font-size: 13px;
	}
	.strip .muted {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		color: var(--muted);
	}
	.strip button {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-height: 32px;
		padding: 0 12px;
		border: 1px solid var(--line);
		border-radius: 999px;
		background: var(--surface);
		font-size: 13px;
		cursor: pointer;
	}
	.nomatch {
		margin: 0 0 10px;
	}
	.strip button.on {
		border-color: var(--text);
		background: var(--text);
		color: var(--bg);
		font-weight: 600;
	}
	.tg {
		flex: none;
		padding: 0 7px;
		border: none;
		border-radius: 999px;
		background: var(--surface-2);
		color: var(--text);
		font-size: 11px;
		cursor: pointer;
	}
	/* the tick of the month's payments: empty while it is ahead, green when paid */
	.paid {
		flex: none;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 20px;
		height: 20px;
		margin-inline-start: 2px;
		padding: 0;
		border: 1.5px solid var(--muted);
		border-radius: 50%;
		background: none;
		cursor: pointer;
	}
	.paid.on {
		border-color: var(--up);
		background: var(--up);
		color: #fff;
	}
	/* paid once in several months and not in this one: switched off — pale, with the month it comes next */
	.row.off {
		opacity: 0.5;
	}
	.offb {
		border: none;
		cursor: pointer;
	}
	.ev.inst {
		display: inline-flex;
		align-items: center;
		gap: 3px;
		text-decoration: none;
	}
	.ev {
		flex: none;
		padding: 0 6px;
		border-radius: 999px;
		background: var(--surface-2);
		color: var(--muted);
		font-size: 11px;
		white-space: nowrap;
	}
	/* the plan of a cell changed after its approval: a small corner at the foot of the number */
	.pcw {
		position: relative;
		display: block;
		min-width: 0;
	}
	.chg {
		position: relative;
	}
	.chg::after {
		content: '';
		position: absolute;
		bottom: 3px;
		right: 1px;
		border-bottom: 7px solid var(--accent);
		border-left: 7px solid transparent;
		opacity: 0.55;
		pointer-events: none;
	}
	/* a row's records in the journal */
	.tg.rec {
		display: inline-flex;
		align-items: center;
		gap: 3px;
		cursor: pointer;
	}
	/* write an expense: always under the thumb */
	.fab {
		position: fixed;
		inset-inline-end: 16px;
		bottom: calc(var(--tabbar-h) + env(safe-area-inset-bottom) + 14px);
		z-index: 15;
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-height: 52px;
		padding: 0 18px 0 14px;
		border: none;
		border-radius: 999px;
		background: var(--accent);
		color: var(--accent-text);
		font-size: 15px;
		font-weight: 700;
		box-shadow: 0 6px 18px rgb(0 0 0 / 0.28);
		cursor: pointer;
	}
	/* the terms that are near or have passed: first on the screen, in red */
	.terms {
		max-width: 600px;
		box-sizing: border-box;
		border-inline-start: 4px solid var(--down);
	}
	.terms h2 {
		color: var(--down);
	}
	.terms ul {
		margin: 6px 0 0;
		padding: 0;
		list-style: none;
	}
	.terms li + li {
		margin-top: 6px;
		padding-top: 6px;
		border-top: 1px solid var(--line);
	}
	.trow {
		display: grid;
		gap: 2px;
		width: 100%;
		padding: 2px 0;
		border: none;
		background: none;
		color: inherit;
		text-align: start;
		cursor: pointer;
	}
	.tdate {
		font-size: 13px;
		font-weight: 700;
		color: var(--down);
	}
	.tprice {
		font-size: 13px;
		color: var(--muted);
	}
	.tnote {
		margin-top: 4px;
		padding: 6px 10px;
		border-radius: 8px;
		background: var(--bg);
		font-size: 14px;
		overflow-wrap: anywhere;
	}
	.ev.term {
		display: inline-flex;
		align-items: center;
		gap: 3px;
		border: none;
		cursor: pointer;
	}
	.ev.term.red {
		background: var(--down);
		color: #fff;
	}
	.termrow {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
		gap: 8px;
	}
	.termrow input,
	#ctags,
	#tafter {
		box-sizing: border-box;
		min-width: 0;
		min-height: 42px;
		padding: 0 10px;
		border: 1px solid var(--line);
		border-radius: 10px;
		background: var(--bg);
		color: inherit;
		font-size: 16px;
	}
	/* a benchmark open in the month's place: its name where the month's name stands */
	.tplhead {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 4px 8px;
		min-width: 0;
		padding: 6px 8px 6px 12px;
		border-radius: var(--r);
		background: var(--surface);
		box-shadow: inset 0 0 0 2px var(--accent);
	}
	.tpltag {
		flex: 1;
		display: inline-flex;
		align-items: center;
		gap: 6px;
		font-size: 12px;
		font-weight: 700;
		color: var(--muted);
	}
	/* the name takes a line of its own: on a phone it would be cut short beside the buttons */
	.tplname {
		order: 3;
		flex: 1 1 100%;
		min-width: 60px;
		min-height: 36px;
		padding: 0 8px;
		border: 1px solid transparent;
		border-radius: 8px;
		background: none;
		font-size: 16px;
		font-weight: 700;
	}
	.tplname:hover,
	.tplname:focus {
		border-color: var(--line);
		outline: none;
	}
	.tplback {
		flex: none;
		min-height: 34px;
		padding: 0 12px;
		border: 1px solid var(--line);
		border-radius: 999px;
		background: none;
		font-size: 13px;
		cursor: pointer;
	}
	.tplnote {
		max-width: 600px;
		margin: 0 0 12px;
	}
	.tpllist {
		display: grid;
		gap: 6px;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.tpllist button {
		display: flex;
		align-items: center;
		gap: 8px;
		width: 100%;
		min-height: 44px;
		padding: 0 12px;
		border: 1px solid var(--line);
		border-radius: 10px;
		background: var(--bg);
		font-size: 15px;
		text-align: start;
		cursor: pointer;
	}
	.tpllist button.on {
		border-color: var(--text);
		font-weight: 700;
	}
	.tplnew {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		gap: 8px;
	}
	.tplnew input {
		box-sizing: border-box;
		min-width: 0;
		min-height: 42px;
		padding: 0 10px;
		border: 1px solid var(--line);
		border-radius: 10px;
		background: var(--bg);
		font-size: 16px;
	}
	.tplnew .tbtn {
		min-height: 42px;
		padding: 0 16px;
		font-size: 15px;
	}
	/* a benchmark holds a plan only: the fact and what is counted from it are put away */
	.bothb.tpl .seg.pf,
	.bothb.tpl .bg .fc,
	.bothb.tpl .bg .tw {
		display: none;
	}
	.bothb.tpl .bg .tn {
		display: block;
	}
	/* nothing is paid in a benchmark */
	.person.tpl .paid {
		display: none;
	}
	@media (min-width: 761px) {
		.bothb.tpl {
			max-width: 560px;
		}
		.bothb.tpl .bg {
			grid-template-columns: minmax(0, 1fr) repeat(2, 94px) 94px 58px;
		}
	}
	.person.tpl:not(.bothb) .grid.row > :nth-child(n + 3):nth-child(-n + 5),
	.person.tpl:not(.bothb) .grid.head > :nth-child(n + 3):nth-child(-n + 5),
	.person.tpl:not(.bothb) .grid.total > :nth-child(n + 3):nth-child(-n + 5),
	.person.tpl:not(.bothb) .grid.ghead > :nth-child(n + 3):nth-child(-n + 4),
	.person.tpl:not(.bothb) .grid.prow > :nth-child(n + 3):nth-child(-n + 5) {
		visibility: hidden;
	}
	/* the columns' names stay under the bar while the table is scrolled: a number is read by its column */
	.bg.bhead,
	.grid.head {
		position: sticky;
		top: var(--bar-h, 0px);
		z-index: 4;
		padding-block: 6px;
		border-bottom: 1px solid var(--line);
		background: var(--surface);
	}
	.fabroom {
		height: 76px;
	}
	/* the handle a category or a group is dragged by: a finger on it does not scroll the page */
	.grip {
		flex: none;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 22px;
		height: 34px;
		color: var(--muted);
		cursor: grab;
		touch-action: none;
	}
	.pick {
		flex: none;
		width: 20px;
		height: 20px;
		margin: 0 2px;
	}
	.dragging {
		position: relative;
		z-index: 2;
		border-radius: 8px;
		background: var(--surface);
		box-shadow: 0 6px 20px rgb(0 0 0 / 0.18);
	}
	.group.target {
		border-radius: 8px;
		box-shadow: inset 0 0 0 2px var(--accent);
	}
	/* both together: the tree once, a column for each person's plan and each person's fact */
	/* a wide screen gives the names their room: a category is read, not guessed from its first letters */
	.bothb {
		max-width: 1040px;
		box-sizing: border-box;
	}
	.bothb > header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
	}
	.bg {
		display: grid;
		/* in pixels, not in em: the heading's smaller letters must not make its columns narrower than the rows' */
		grid-template-columns: minmax(0, 1fr) repeat(4, 94px) 94px 58px;
		align-items: center;
		gap: 2px 4px;
	}
	.bg.bhead {
		margin: 12px 0 2px;
		font-size: 12px;
		font-weight: 600;
		color: var(--muted);
	}
	.bg.bhead span:first-child {
		padding-inline-start: 8px;
	}
	.bg.bhead small {
		display: block;
		font-size: 10px;
		font-weight: 700;
		letter-spacing: 0.04em;
		text-transform: uppercase;
	}
	.bg.bhead .dot {
		display: inline-block;
		margin-inline-end: 4px;
	}
	.bg.total {
		padding-top: 8px;
		border-top: 2px solid var(--line);
		font-weight: 700;
	}
	.bg.total span:first-child {
		padding-inline-start: 8px;
	}
	.bg .tn,
	.bothb .seg.pf {
		display: none;
	}
	/* the single block's rules put the tools into its fifth column: here they stand in the last one */
	.bothb .bg > .gtools,
	.bothb .bg.row > .rtools {
		grid-column: auto;
		grid-row: auto;
		justify-self: end;
	}
	.rtools {
		display: flex;
		justify-content: flex-end;
		gap: 2px;
	}
	/* a row's plan divided in halves between the two; green — it already is */
	.icon.half {
		font-size: 15px;
		font-weight: 700;
	}
	.icon.half.even {
		color: var(--up);
		cursor: default;
	}
	.bothb .bg > .ncell {
		grid-column: auto;
		grid-row: auto;
	}
	/* a phone has room for two people in one of the two — the plan or the fact — and their sum */
	@media (max-width: 760px) {
		/* a category's name takes a line of its own: under it — one number for each of the two and their sum */
		.bg {
			/* minmax(0, …): a long sum must not push the table wider than the screen */
			grid-template-columns: repeat(3, minmax(0, 1fr)) 26px;
		}
		.bg.total .num {
			font-size: 14px;
		}
		/* the empty cell of the tools keeps its place by the heading, or the first sum would land in it */
		.bg.total > span:last-child {
			grid-column: 4;
			grid-row: 1;
		}
		.bothb .bg > .ncell,
		.bg.total > span:first-child {
			grid-column: 1 / 4;
			grid-row: 1;
		}
		.bothb .bg > .gtools,
		.bothb .bg.row .rtools > .more {
			grid-column: 4;
			grid-row: 1;
		}
		/* the halves button stands by the numbers it divides — and only while the plan is shown */
		.bothb .bg.row > .rtools {
			display: contents;
		}
		.bothb .bg.row .rtools > .half {
			grid-column: 4;
			grid-row: 2;
			width: 26px;
		}
		.bothb:not(.showplan) .bg.row .half {
			display: none;
		}
		.bg.bhead > span:first-child {
			display: none;
		}
		.bg.row {
			padding-bottom: 4px;
		}
		.bothb .seg.pf {
			display: grid;
			width: 150px;
		}
		.bg .tn {
			display: block;
		}
		.bg .tw,
		.bothb:not(.showplan) .bg .pc,
		.bothb.showplan .bg .fc,
		.bg.bhead small,
		.bg .gadd {
			display: none;
		}
	}
	.mergerow {
		display: flex;
		gap: 8px;
	}
	.mergerow select {
		flex: 1;
		min-width: 0;
	}
	/* the groups' names in one row that stays at the top: a tap leads to the group and opens it */
	/* one bar for the table: it stays at the top of the screen while the table is scrolled */
	.jwrap {
		display: contents;
	}
	.fview {
		display: inline-flex;
		gap: 2px;
		margin: 14px 0 10px;
		padding: 2px;
		border-radius: 10px;
		background: var(--surface-2);
	}
	.fview button {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-height: 36px;
		padding: 0 14px;
		border: none;
		border-radius: 8px;
		background: none;
		color: var(--muted);
		font-size: 14px;
		cursor: pointer;
	}
	.fview button.on {
		background: var(--surface);
		color: var(--text);
		font-weight: 700;
		box-shadow: 0 0 0 1px var(--line);
	}
	.tbar {
		position: sticky;
		top: 0;
		z-index: 6;
		display: grid;
		gap: 6px;
		margin: 0 -12px 12px;
		padding: 8px 12px;
		border-bottom: 1px solid var(--line);
		background: var(--bg);
	}
	.trow,
	.jump {
		display: flex;
		align-items: center;
		gap: 6px;
		min-width: 0;
		overflow-x: auto;
		scrollbar-width: none;
	}
	.trow::-webkit-scrollbar,
	.jump::-webkit-scrollbar {
		display: none;
	}
	/* the tools are buttons with a sign; the groups under them are plain pills */
	.tbtn {
		flex: none;
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-height: 34px;
		padding: 0 11px;
		border: 1px solid var(--line);
		border-radius: 10px;
		background: var(--surface);
		font-size: 13px;
		white-space: nowrap;
		cursor: pointer;
	}
	.tbtn.on {
		border-color: var(--text);
		background: var(--text);
		color: var(--bg);
		font-weight: 600;
	}
	.tbtn.has {
		border-color: var(--text);
	}
	.tbtn i {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-width: 18px;
		height: 18px;
		border-radius: 9px;
		background: var(--text);
		color: var(--bg);
		font-size: 11px;
		font-style: normal;
		font-weight: 700;
	}
	.tbtn.on i {
		background: var(--bg);
		color: var(--text);
	}
	.tbtn:disabled {
		opacity: 0.4;
	}
	.tbtn.del {
		border-color: var(--down);
		color: var(--down);
		font-weight: 600;
	}
	.tsep {
		flex: none;
		width: 1px;
		height: 20px;
		background: var(--line);
	}
	.tcount {
		flex: none;
		padding-inline-end: 4px;
		font-size: 13px;
	}
	.thint {
		margin: 0;
		font-size: 13px;
		color: var(--muted);
	}
	.fpanel {
		display: grid;
		gap: 10px;
		max-width: 600px;
		max-height: 60dvh;
		box-sizing: border-box;
		padding: 10px 12px;
		border: 1px solid var(--line);
		border-radius: 12px;
		background: var(--surface);
		overflow-y: auto;
	}
	.fgroup {
		display: grid;
		grid-template-columns: 96px minmax(0, 1fr);
		align-items: start;
		gap: 8px;
	}
	.flabel {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		min-height: 32px;
		font-size: 12px;
		color: var(--muted);
	}
	.fchips,
	.factive {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px;
	}
	.fchips button,
	.factive button {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-height: 32px;
		padding: 0 12px;
		border: 1px solid var(--line);
		border-radius: 999px;
		background: var(--bg);
		font-size: 13px;
		cursor: pointer;
	}
	.fchips button.on,
	.factive button.on {
		border-color: var(--text);
		background: var(--text);
		color: var(--bg);
		font-weight: 600;
	}
	.fchips small {
		opacity: 0.7;
	}
	.fend {
		display: flex;
		align-items: center;
		justify-content: flex-end;
		gap: 12px;
	}
	.tbar .reset {
		min-height: 32px;
		padding: 0 4px;
		border: none;
		background: none;
		color: var(--muted);
		font-size: 13px;
		text-decoration: underline;
		cursor: pointer;
	}
	@media (max-width: 520px) {
		.fgroup {
			grid-template-columns: minmax(0, 1fr);
			gap: 2px;
		}
		.flabel {
			min-height: 0;
		}
	}
	.jump button {
		flex: none;
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-height: 32px;
		padding: 0 12px;
		border: 1px solid var(--line);
		border-radius: 999px;
		background: var(--surface);
		font-size: 13px;
		white-space: nowrap;
		cursor: pointer;
	}
	.group {
		scroll-margin-top: 56px;
	}
	.chev {
		transition: transform 0.15s;
	}
	.shut .chev {
		transform: rotate(-90deg);
	}
	:global([dir='rtl']) .shut .chev {
		transform: rotate(90deg);
	}
	.head {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-end;
		justify-content: space-between;
		gap: 8px 16px;
		margin: 8px 0 12px;
	}
	h1 {
		margin: 0;
		font-size: 26px;
	}
	.remind {
		margin: 2px 0 0;
		font-size: 13px;
		font-style: italic;
		color: var(--muted);
	}
	.card,
	.person {
		padding: 12px 14px;
		border-radius: var(--r);
		background: var(--surface);
	}
	.card {
		margin-bottom: 12px;
	}
	h2 {
		margin: 0;
		font-size: 18px;
	}
	.blocks {
		display: grid;
		gap: 12px;
	}
	/* a block alone keeps the width it has beside another one: stretched over the whole screen, a category's name and
	   its numbers stand too far apart to be read as one row (owner 2.12.2026) */
	.blocks:not(.two) {
		max-width: 600px;
	}
	@media (min-width: 1000px) {
		.blocks.two {
			grid-template-columns: 1fr 1fr;
			align-items: start;
		}
	}
	.person {
		border-inline-start: 4px solid var(--c);
	}
	.person h2 {
		display: flex;
		align-items: center;
		gap: 8px;
	}
	.dot {
		flex: none;
		width: 10px;
		height: 10px;
		border-radius: 50%;
		background: var(--c);
	}
	.sum {
		display: flex;
		flex-wrap: wrap;
		gap: 6px 18px;
		margin: 8px 0 0;
	}
	.sum div {
		display: flex;
		flex-direction: column;
	}
	.sum .sep {
		padding-inline-start: 18px;
		border-inline-start: 1px solid var(--line);
	}
	.sum dt {
		font-size: 12px;
		color: var(--muted);
	}
	.sum dd {
		margin: 0;
		font-weight: 700;
	}
	.note {
		margin: 8px 0 0;
		font-size: 13px;
		color: var(--muted);
	}
	.card h2 {
		display: flex;
		align-items: center;
		gap: 8px;
	}
	.sum small {
		font-weight: 400;
		color: var(--muted);
	}
	.splitrow {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px 12px;
		margin-top: 10px;
	}
	.seg.small {
		display: inline-grid;
	}
	.seg.small button {
		min-height: 34px;
		padding: 0 12px;
		font-size: 14px;
	}
	.seg.small button.on {
		background: var(--surface);
		font-weight: 700;
	}
	.pct {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		font-size: 14px;
	}
	.pct input {
		width: 4.5em;
		min-height: 34px;
		padding: 0 8px;
		border: 1px solid var(--line);
		border-radius: 8px;
		background: var(--bg);
		text-align: right;
	}
	.verdict {
		margin: 12px 0 0;
		font-size: 17px;
	}
	:global([dir='rtl']) .arrow {
		display: inline-block;
		transform: scaleX(-1);
	}
	.pill {
		margin-top: 8px;
		min-height: 38px;
		padding: 0 14px;
		border: 1px solid var(--line);
		border-radius: 999px;
		background: none;
		cursor: pointer;
	}
	.note.ok {
		color: var(--up);
		font-weight: 600;
	}
	.check {
		display: flex;
		align-items: center;
		gap: 8px;
		min-height: 40px;
	}
	.note a {
		color: inherit;
	}
	.banner button {
		border: none;
		background: none;
		padding: 0;
		color: var(--text);
		font-weight: 700;
		text-decoration: underline;
		cursor: pointer;
	}
	/* one grid for the head, the groups and the rows, so the columns stand under each other */
	.grid {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 5.6em 6em 5.4em 5.6em 28px;
		align-items: center;
		gap: 2px 4px;
	}
	.r {
		text-align: right;
		padding-inline: 6px;
	}
	.head.grid {
		margin: 14px 0 2px;
		font-size: 11px;
		font-weight: 700;
		letter-spacing: 0.04em;
		text-transform: uppercase;
		color: var(--muted);
	}
	.head.grid span:first-child {
		padding-inline-start: 8px;
	}
	.group {
		padding: 4px 0;
		border-top: 1px solid var(--line);
	}
	.ghead {
		font-weight: 700;
		color: var(--c);
	}
	.ghead .num {
		font-size: 13px;
	}
	.ncell {
		display: flex;
		align-items: center;
		min-width: 0;
	}
	/* the family's expense: a small sign by the name; one person's — a figure of that person's colour */
	.sh {
		flex: none;
		display: inline-flex;
		padding-inline: 2px 6px;
		color: var(--muted);
	}
	.sh.who {
		color: var(--c);
	}
	/* the name keeps its width inside the comment's wrapper */
	.ncell > :global(.cm) {
		flex: 1 1 auto;
	}
	/* who pays for what */
	.wh {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
	}
	.wh h2 {
		margin: 0;
	}
	.wt {
		width: 100%;
		max-width: 560px;
		margin-top: 8px;
		border-collapse: collapse;
		font-size: 14px;
	}
	.wt th,
	.wt td {
		padding: 7px 4px;
		border-bottom: 1px solid var(--line);
		text-align: end;
		font-weight: 400;
		white-space: nowrap;
	}
	.wt thead th {
		font-size: 12px;
		color: var(--muted);
	}
	.wt tbody th,
	.wt tfoot th {
		text-align: start;
		white-space: normal;
	}
	.wt th .dot {
		display: inline-block;
		margin-inline-end: 6px;
	}
	.wt .fam {
		font-weight: 700;
	}
	/* a group's name in «на семью по группам» leads to the group in the table */
	.wt .lnk {
		padding: 0;
		border: none;
		background: none;
		color: inherit;
		font: inherit;
		text-align: start;
		text-decoration: underline dotted;
		text-underline-offset: 3px;
		cursor: pointer;
	}
	.wt tfoot th,
	.wt tfoot td {
		border-bottom: none;
		border-top: 2px solid var(--line);
		font-weight: 700;
	}
	.wt.wg tbody tr:last-child th,
	.wt.wg tbody tr:last-child td {
		border-bottom: none;
	}
	.share {
		display: grid;
		gap: 5px;
		max-width: 560px;
		margin-top: 12px;
		font-size: 13px;
	}
	.sharebar {
		display: flex;
		gap: 2px;
		height: 8px;
	}
	.sharebar i {
		flex: 0 0 0;
		min-width: 4px;
		border-radius: 4px;
		background: var(--c);
	}
	.sharelabels {
		display: flex;
		flex-wrap: wrap;
		gap: 4px 16px;
	}
	.sharelabels > span {
		display: inline-flex;
		align-items: center;
		gap: 6px;
	}
	.wtoggle {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		min-height: 36px;
		margin-top: 8px;
		padding: 0;
		border: none;
		background: none;
		font-size: 13px;
		font-weight: 600;
		color: var(--muted);
		cursor: pointer;
	}
	.wtoggle :global(svg) {
		transition: transform 0.15s;
	}
	.wtoggle[aria-expanded='false'] :global(svg) {
		transform: rotate(-90deg);
	}
	:global([dir='rtl']) .wtoggle[aria-expanded='false'] :global(svg) {
		transform: rotate(90deg);
	}
	.whomseg {
		grid-auto-flow: row;
		grid-template-columns: repeat(auto-fit, minmax(70px, 1fr));
	}
	.whomseg button {
		min-width: 0;
		padding: 4px 6px;
		font-size: 13px;
		line-height: 1.15;
	}
	.whomseg button.on {
		background: var(--surface);
		font-weight: 700;
		box-shadow: 0 0 0 1px var(--line);
	}
	.sheet textarea {
		box-sizing: border-box;
		width: 100%;
		min-height: 54px;
		padding: 8px 10px;
		border: 1px solid var(--line);
		border-radius: 10px;
		background: var(--bg);
		color: inherit;
		font: inherit;
		font-size: 16px;
		resize: vertical;
	}
	.name {
		box-sizing: border-box;
		width: 100%;
		min-width: 0;
		min-height: 34px;
		padding: 0 8px;
		border: 1px solid transparent;
		border-radius: 8px;
		background: none;
		text-overflow: ellipsis;
	}
	.ghead .name {
		font-weight: 700;
		color: var(--c);
		text-transform: uppercase;
		font-size: 13px;
		letter-spacing: 0.03em;
	}
	.row .name {
		padding-inline-start: 16px;
	}
	.name:hover {
		border-color: var(--line);
	}
	.name:focus {
		outline: none;
		border-color: var(--text);
		background: var(--bg);
		color: var(--text);
	}
	.left {
		font-size: 13px;
		font-weight: 600;
	}
	.run {
		font-size: 12px;
		color: var(--muted);
	}
	.archived .name {
		text-decoration: line-through;
		color: var(--muted);
	}
	.icon {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 28px;
		height: 30px;
		padding: 0;
		border: none;
		border-radius: 8px;
		background: none;
		color: var(--muted);
		cursor: pointer;
	}
	.gtools {
		grid-column: 5 / 7;
		display: flex;
		justify-content: flex-end;
		gap: 2px;
	}
	.icon.gadd {
		background: var(--surface-2);
		color: var(--text);
	}
	.total {
		padding: 8px 0 2px;
		border-top: 2px solid var(--line);
		font-weight: 800;
	}
	.total span:first-child {
		padding-inline-start: 8px;
	}
	.adds {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		margin-top: 10px;
	}
	.adds button {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		min-height: 36px;
		padding: 0 12px;
		border: 1px solid var(--line);
		border-radius: 999px;
		background: none;
		font-size: 14px;
		cursor: pointer;
	}
	.adds .primary {
		border: none;
		background: var(--accent);
		color: var(--accent-text);
		font-weight: 700;
	}
	/*
	 * The block's own width decides, not the screen's: two blocks side by side on a computer are each narrow.
	 * Narrow — the running column goes; a phone — the name takes a line of its own, the numbers stand under it.
	 */
	.person {
		container-type: inline-size;
	}
	@container (max-width: 700px) {
		.grid {
			grid-template-columns: minmax(0, 1fr) 5.4em 6em 5.6em 58px;
		}
		.run {
			display: none !important;
		}
		.gtools {
			grid-column: 5;
		}
		.row > .icon {
			justify-self: end;
		}
	}
	@container (max-width: 470px) {
		.grid {
			grid-template-columns: 1fr 1fr 1fr 28px;
		}
		.head.grid span:first-child {
			display: none;
		}
		.row,
		.ghead,
		.total {
			padding-bottom: 4px;
		}
		.row > .ncell,
		.total > span:first-child {
			grid-column: 1 / 4;
			grid-row: 1;
		}
		.ghead > .ncell {
			grid-column: 1 / 3;
			grid-row: 1;
		}
		.ghead > .gtools {
			grid-column: 3 / 5;
			grid-row: 1;
		}
		.row > .icon {
			grid-column: 4;
			grid-row: 1;
		}
		.row > :global(input:nth-child(2)),
		.ghead > :nth-child(2),
		.total > :nth-child(2) {
			grid-column: 1;
			grid-row: 2;
		}
		.row > :global(input:nth-child(3)),
		.ghead > :nth-child(3),
		.total > :nth-child(3) {
			grid-column: 2;
			grid-row: 2;
		}
		.row > .left,
		.ghead > .left,
		.total > .left {
			grid-column: 3;
			grid-row: 2;
		}
		.row .name {
			padding-inline-start: 8px;
			font-weight: 600;
		}
	}
	.error {
		padding: 8px 12px;
		border-radius: 10px;
		background: var(--surface);
		color: var(--down);
	}
	.backdrop {
		position: fixed;
		inset: 0;
		z-index: 20;
		background: rgb(0 0 0 / 0.35);
	}
	.sheet {
		position: fixed;
		inset-inline: 0;
		bottom: 0;
		z-index: 21;
		max-width: 560px;
		margin: 0 auto;
		display: flex;
		flex-direction: column;
		gap: 8px;
		padding: 10px 16px calc(env(safe-area-inset-bottom) + 16px);
		border-radius: 16px 16px 0 0;
		background: var(--surface);
		box-shadow: 0 -10px 30px rgb(0 0 0 / 0.2);
		/* a long list of a category's settings scrolls inside the sheet, not off the screen */
		max-height: 88dvh;
		overflow-y: auto;
	}
	.sheet header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		min-height: 40px;
	}
	.link,
	.quiet {
		border: none;
		background: none;
		cursor: pointer;
	}
	.link {
		font-weight: 600;
	}
	.quiet {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 6px;
		min-height: 44px;
		color: var(--muted);
	}
	.lbl {
		font-size: 13px;
		color: var(--muted);
	}
	select {
		min-height: 42px;
		padding: 0 10px;
		border: 1px solid var(--line);
		border-radius: 10px;
		background: var(--bg);
	}
	.seg {
		display: grid;
		grid-auto-flow: column;
		grid-auto-columns: 1fr;
		gap: 2px;
		padding: 2px;
		border-radius: 10px;
		background: var(--surface-2);
	}
	.seg button {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 6px;
		min-height: 40px;
		border: none;
		border-radius: 8px;
		background: none;
		cursor: pointer;
	}
	/* a tag's row on a narrow block: its name, the plan, the fact and the cross stand in one line */
	@container (max-width: 470px) {
		.prow > .left {
			display: none;
		}
	}
	/* a sum that opens what it is made of: it reads as a figure, a tap shows its records */
	.sumbtn {
		padding: 2px 4px;
		margin: -2px -4px;
		border: none;
		border-radius: 6px;
		background: none;
		color: inherit;
		font: inherit;
		text-decoration: underline dotted var(--muted);
		text-underline-offset: 3px;
		cursor: pointer;
	}
	.sumbtn:hover {
		background: var(--surface-2);
	}
</style>
