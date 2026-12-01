<script lang="ts">
	import { onMount, tick } from 'svelte';
	import Plus from '@lucide/svelte/icons/plus';
	import Ellipsis from '@lucide/svelte/icons/ellipsis';
	import ArrowUp from '@lucide/svelte/icons/arrow-up';
	import ArrowDown from '@lucide/svelte/icons/arrow-down';
	import Archive from '@lucide/svelte/icons/archive';
	import Users from '@lucide/svelte/icons/users';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import GripVertical from '@lucide/svelte/icons/grip-vertical';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import Check from '@lucide/svelte/icons/check';
	import X from '@lucide/svelte/icons/x';
	import type { Tag } from '#lib/tags.js';
	import { foldStore } from '#lib/groups.js';
	import Money from '#lib/Money.svelte';
	import Comment from '#lib/Comment.svelte';
	import { cellKey, comments, loadComments, saveComment } from '#lib/comments.svelte.js';
	import { isShared, settle, sharedPaid, type Split } from '#lib/shared.js';
	import AmountInput from '#lib/AmountInput.svelte';
	import HelpIcon from '#lib/help/HelpIcon.svelte';
	import MonthNav from '#lib/MonthNav.svelte';
	import ViewSwitch from '#lib/ViewSwitch.svelte';
	import { dueIn, EVERY, frameBalance, nextDueMonth, personFrame, type Category, type Cell, type FrameBalance, type PersonFrame, type TagCell } from '#lib/frame.js';
	import { fmt } from '#lib/money.js';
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
		money: { personId: number; income: number; received: number; charged: number; settled: number; future: number }[];
		source: string | null;
		sourceNext: string | null;
		planMonths: string[];
		split: Split;
		tags: Tag[];
		catTags: Record<number, number[]>;
		due: { goalId: number; name: string; amount: number; personId: number; categoryId: number | null }[];
		tagCells: TagCell[];
		incomes: { id: number; personId: number; label: string; expr: string | null; amount: number | null }[];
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
	const shown = $derived(ui.view === 'all' ? frames : frames.filter((f) => f.personId === ui.view));
	const moneyOf = (id: number) => data?.money.find((m) => m.personId === id) ?? { income: 0, received: 0, charged: 0, settled: 0, future: 0 };
	const balanceOf = (f: PersonFrame) => frameBalance(f, moneyOf(f.personId).income, moneyOf(f.personId).charged);
	const family = $derived(
		frameBalance(
			{ plan: frames.reduce((s, f) => s + f.plan, 0), fact: frames.reduce((s, f) => s + f.fact, 0) },
			// what one passed to the other is not the family's income
			(data?.money ?? []).reduce((s, m) => s + m.income - m.received, 0),
			(data?.money ?? []).reduce((s, m) => s + m.charged, 0)
		)
	);
	const person = (id: number) => data?.people.find((p) => p.id === id);
	// paid once in several months: outside its months the row is switched off — dimmed, with the month it comes next
	const off = (c: Category) => !dueIn(c, ui.month);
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
	const skipGroup = (rows: { cat: Category }[]) => rows.length > 0 && rows.every((r) => skip(r.cat));
	const notNowCount = $derived((data?.categories ?? []).filter((c) => !c.isGroup && !c.archived && notNow(c)).length);
	async function switchOff(catId: number) {
		const to = !manualOff(catId);
		for (const c of planned(catId)) {
			try {
				const { cell } = await api('/api/frame', { action: 'cell', month: ui.month, personId: c.personId, categoryId: catId, off: to });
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
		frames.forEach((f, i) =>
			f.groups.forEach((g) => {
				const key = g.group ? `g${g.group.id}` : 'loose';
				let k = index.get(key);
				if (k === undefined) {
					k = out.length;
					index.set(key, k);
					out.push({ key, group: g.group, plan: frames.map(() => 0), fact: frames.map(() => 0), rows: [] });
				}
				out[k].plan[i] += g.plan;
				out[k].fact[i] += g.fact;
				for (const r of g.rows) {
					let row = out[k].rows.find((x) => x.cat.id === r.cat.id);
					if (!row) out[k].rows.push((row = { cat: r.cat, cells: frames.map(() => undefined) }));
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
			data = await api('/api/frame', { action: 'tagcell', month: ui.month, personId, categoryId, tag, ...patch });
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
	const shared = (c: Category) => isShared(c, data?.categories ?? []);
	/** shared only because its group is: the mark is the group's to change */
	const byGroup = (c: Category) => !c.isGroup && !c.shared && shared(c);
	const anyShared = $derived((data?.categories ?? []).some((c) => c.shared && !c.archived));
	const settlement = $derived.by(() => {
		if (!data || data.people.length !== 2) return null;
		const side = (id: number) => ({ personId: id, paid: sharedPaid(id, data!.categories, data!.cells), income: moneyOf(id).income - moneyOf(id).received, passed: moneyOf(id).settled });
		const [a, b] = data.people;
		return { ...settle(side(a.id), side(b.id), data.split), paid: [side(a.id).paid, side(b.id).paid] };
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

	async function load(m = ui.month) {
		try {
			data = await api(`/api/frame?m=${m}`);
			if (m !== ui.month) recorded = false;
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
			data = await api('/api/frame', { month: ui.month, ...body });
			problem = null;
			return true;
		} catch (e) {
			problem = (e as Error).message;
			return false;
		}
	}
	async function setCell(personId: number, categoryId: number, patch: { planExpr?: string; factExpr?: string }): Promise<string | null> {
		try {
			const { cell } = await api('/api/frame', { action: 'cell', month: ui.month, personId, categoryId, ...patch });
			if (data) data.cells = [...data.cells.filter((c) => c.categoryId !== categoryId || c.personId !== personId), ...(cell ? [cell] : [])];
			return null;
		} catch (e) {
			return (e as Error).message;
		}
	}
	async function addCategory(personId: number, parentId: number | null, isGroup = false) {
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
</script>

{#snippet money(b: FrameBalance, withIncome: boolean, future = 0)}
	<dl class="sum">
		<div><dt>{t('frame.income')}</dt><dd class="num">{fmt(b.income, i18n.locale)}</dd></div>
		<div><dt>{t('frame.plan')}</dt><dd class="num">{fmt(b.plan, i18n.locale)}</dd></div>
		<div>
			<dt>{b.free < 0 ? t('frame.over') : t('frame.free')}</dt>
			<dd class="num {sign(b.free)}">{fmt(b.free, i18n.locale, { sign: true })}</dd>
		</div>
		<div class="sep"><dt>{t('frame.fact')}</dt><dd class="num">{fmt(b.fact, i18n.locale)}</dd></div>
		<div><dt>{t('frame.left')}</dt><dd class="num {sign(b.left)}">{fmt(b.left, i18n.locale, { sign: true })}</dd></div>
	</dl>
	{#if b.charged}
		<p class="note">
			{t('frame.charged')}: <span class="num">{fmt(b.charged, i18n.locale)}</span>{#if b.unsorted}
				{' — '}<span class="num">{fmt(Math.abs(b.unsorted), i18n.locale)}</span> {b.unsorted > 0 ? t('frame.unsorted') : t('frame.oversorted')}{/if}
			<HelpIcon topic="frame.charged" size={15} />
		</p>
	{:else if withIncome && !b.income}
		<p class="note">{t('frame.noIncome')}</p>
	{/if}
	{#if future}<p class="note"><a href="/future">{t('frame.future')}</a>: <span class="num">{fmt(future, i18n.locale)}</span></p>{/if}
{/snippet}

{#snippet block(f: PersonFrame)}
	{@const p = person(f.personId)}
	{@const mine = data?.categories ?? []}
	<section class="person" data-person={f.personId} style:--c={tint(p)} aria-label={p?.name}>
		<header>
			<h2><span class="dot"></span>{p?.name} <HelpIcon topic="frame.income" /></h2>
		</header>
		{@render money(balanceOf(f), true, moneyOf(f.personId).future)}

		{#if !mine.length}
			<p class="note">{t('frame.empty')}</p>
			<div class="adds">
				<button class="primary" onclick={() => act({ action: 'seed', lang: i18n.lang })}>{t('frame.starter')}</button>
				<button onclick={() => addCategory(f.personId, null, true)}><Plus size={16} /> {t('cat.addGroup')}</button>
				<button onclick={() => addCategory(f.personId, null)}><Plus size={16} /> {t('cat.add')}</button>
			</div>
		{:else}
			{#if !hasPlan(f) && (data?.source || data?.sourceNext)}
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
								<input class="name" data-cat={gr.id} value={gr.name} maxlength="80" aria-label={t('cat.group')} onchange={(e) => rename(gr, e.currentTarget.value)} />
								{#if gr.shared}<span class="sh" title={t('cat.shared')}><Users size={13} /></span>{/if}
							</span>
							<span class="r num">{fmt(g.plan, i18n.locale)}</span>
							<span class="r num">{fmt(g.fact, i18n.locale)}</span>
							<span class="r num left {sign(g.plan - g.fact)}">{g.plan || g.fact ? fmt(g.plan - g.fact, i18n.locale, { sign: true }) : ''}</span>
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
								<input class="name" data-cat={r.cat.id} value={r.cat.name} maxlength="80" aria-label={t('frame.cat')} onchange={(e) => rename(r.cat, e.currentTarget.value)} />
								{#if shared(r.cat)}<span class="sh" title={t('cat.shared')}><Users size={13} /></span>{/if}
								{#if r.cat.every > 1}<span class="ev" title={t(`every.${r.cat.every}` as Key)}>1/{r.cat.every}{#if off(r.cat)} · {shortMonth(nextDueMonth(r.cat, ui.month))}{/if}</span>{/if}
								{@render marks(r.cat, f.personId)}
							</span>
							<Comment text={comments.map[kp]} onSave={(x) => saveComment(kp, x)}><AmountInput quiet col="plan-{f.personId}" label="{t('frame.plan')}: {r.cat.name}" value={r.cell?.plan ?? null} expr={r.cell?.planExpr ?? null} onCommit={(x) => setCell(f.personId, r.cat.id, { planExpr: x })} /></Comment>
							<Comment text={comments.map[kf]} onSave={(x) => saveComment(kf, x)}><AmountInput col="fact-{f.personId}" label="{t('frame.fact')}: {r.cat.name}" value={r.cell?.fact ?? null} expr={r.cell?.factExpr ?? null} onCommit={(x) => setCell(f.personId, r.cat.id, { factExpr: x })} /></Comment>
							<span class="r num left {sign(r.left)}">{r.plan || r.fact ? fmt(r.left, i18n.locale, { sign: true }) : ''}</span>
							<span class="r num run">{r.fact ? fmt(r.runningFact, i18n.locale) : ''}</span>
							<button class="icon" aria-label="{t('cat.more')}: {r.cat.name}" onclick={() => (more = r.cat)}><Ellipsis size={16} /></button>
						</div>
						{#if openParts.includes(r.cat.id)}{@render parts(r.cat, [f.personId], 'grid')}{/if}
					{/each}
				</div>
			{/each}
			<div class="grid total">
				<span>{t('frame.total')}</span>
				<span class="r num">{fmt(f.plan, i18n.locale)}</span>
				<span class="r num">{fmt(f.fact, i18n.locale)}</span>
				<span class="r num left {sign(f.plan - f.fact)}">{fmt(f.plan - f.fact, i18n.locale, { sign: true })}</span>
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
	{#if manualOff(c.id)}<button class="ev offb" title={t('cat.off.on')} onclick={() => switchOff(c.id)}>{t('cat.off')}</button>{/if}
	{#each tagsOf(c) as tg (tg)}<button class="tg" onclick={() => (onlyTag = onlyTag === tg ? null : tg)}>#{tagName(tg)}</button>{/each}
	{#if cellsOf(c.id, personId).length}
		{@const done = isPaid(c.id, personId)}
		<button class="paid" class:on={done} role="checkbox" aria-checked={done} aria-label="{t('cat.paid')}: {c.name}" title={t('cat.paid')} onclick={() => togglePaid(c.id, personId)}>{#if done}<Check size={13} />{/if}</button>
	{/if}
{/snippet}

{#snippet parts(c: Category, pids: number[], kind: 'grid' | 'bg')}
	{@const names = partNames(c.id)}
	<div class="parts">
		{#each names as tg (tg)}
			<div class="{kind} prow">
				<span class="ncell ptag">#{tg}</span>
				{#each pids as pid (pid)}<span class={kind === 'bg' ? 'pc' : ''}><AmountInput quiet col="tp-{pid}" label="{t('frame.plan')} #{tg}: {c.name}" value={partCell(c.id, pid, tg)?.plan ?? null} expr={partCell(c.id, pid, tg)?.planExpr ?? null} onCommit={(x) => setPart(pid, c.id, tg, { planExpr: x })} /></span>{/each}
				{#each pids as pid (pid)}<span class={kind === 'bg' ? 'fc' : ''}><AmountInput col="tf-{pid}" label="{t('frame.fact')} #{tg}: {c.name}" value={partCell(c.id, pid, tg)?.fact ?? null} expr={partCell(c.id, pid, tg)?.factExpr ?? null} onCommit={(x) => setPart(pid, c.id, tg, { factExpr: x })} /></span>{/each}
				{#if kind === 'bg'}<span class="r num tn">{fmt(pids.reduce((n, pid) => n + (partCell(c.id, pid, tg)?.[val] ?? 0), 0) || null, i18n.locale)}</span><span class="tw"></span><button class="icon" aria-label="{t('line.delete')}: #{tg}" title={t('line.delete')} onclick={() => removePart(c.id, tg, pids)}><X size={14} /></button>{:else}<span class="left"></span><span class="run"></span><button class="icon" aria-label="{t('line.delete')}: #{tg}" title={t('line.delete')} onclick={() => removePart(c.id, tg, pids)}><X size={14} /></button>{/if}
			</div>
		{/each}
		{#if names.length && pids.some((pid) => rest(c.id, pid, 'plan') || rest(c.id, pid, 'fact'))}
			<div class="{kind} prow restrow">
				<span class="ncell ptag">{t('cat.untagged')}</span>
				{#each pids as pid (pid)}<span class="r num {kind === 'bg' ? 'pc' : ''}">{rest(c.id, pid, 'plan') ? fmt(rest(c.id, pid, 'plan'), i18n.locale) : ''}</span>{/each}
				{#each pids as pid (pid)}<span class="r num {kind === 'bg' ? 'fc' : ''}">{rest(c.id, pid, 'fact') ? fmt(rest(c.id, pid, 'fact'), i18n.locale) : ''}</span>{/each}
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
	<section class="person bothb" class:showplan={val === 'plan'} aria-label={t('view.all')}>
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
								<input class="name" data-cat={gr.id} value={gr.name} maxlength="80" aria-label={t('cat.group')} onchange={(e) => rename(gr, e.currentTarget.value)} />
								{#if gr.shared}<span class="sh" title={t('cat.shared')}><Users size={13} /></span>{/if}
							</span>
							{#each g.plan as x, i (i)}<span class="r num pc">{x ? fmt(x, i18n.locale) : ''}</span>{/each}
							{#each g.fact as x, i (i)}<span class="r num fc">{x ? fmt(x, i18n.locale) : ''}</span>{/each}
							<span class="r num tn">{fmt(sum(val === 'plan' ? g.plan : g.fact), i18n.locale)}</span>
							<span class="r num tw {sign(sum(g.plan) - sum(g.fact))}">{sum(g.plan) || sum(g.fact) ? fmt(sum(g.plan) - sum(g.fact), i18n.locale, { sign: true }) : ''}</span>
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
								<input class="name" data-cat={r.cat.id} value={r.cat.name} maxlength="80" aria-label={t('frame.cat')} onchange={(e) => rename(r.cat, e.currentTarget.value)} />
								{#if shared(r.cat)}<span class="sh" title={t('cat.shared')}><Users size={13} /></span>{/if}
								{#if r.cat.every > 1}<span class="ev" title={t(`every.${r.cat.every}` as Key)}>1/{r.cat.every}{#if off(r.cat)} · {shortMonth(nextDueMonth(r.cat, ui.month))}{/if}</span>{/if}
								{@render marks(r.cat, undefined)}
							</span>
							{#each frames as f, i (f.personId)}
								{@const k = cellKey(r.cat.id, f.personId, ui.month, 'plan')}
								<span class="pc"><Comment text={comments.map[k]} onSave={(x) => saveComment(k, x)}><AmountInput quiet col="plan-{f.personId}" label="{t('frame.plan')}, {person(f.personId)?.name}: {r.cat.name}" value={r.cells[i]?.cell?.plan ?? null} expr={r.cells[i]?.cell?.planExpr ?? null} onCommit={(x) => setCell(f.personId, r.cat.id, { planExpr: x })} /></Comment></span>
							{/each}
							{#each frames as f, i (f.personId)}
								{@const k = cellKey(r.cat.id, f.personId, ui.month, 'fact')}
								<span class="fc"><Comment text={comments.map[k]} onSave={(x) => saveComment(k, x)}><AmountInput col="fact-{f.personId}" label="{t('frame.fact')}, {person(f.personId)?.name}: {r.cat.name}" value={r.cells[i]?.cell?.fact ?? null} expr={r.cells[i]?.cell?.factExpr ?? null} onCommit={(x) => setCell(f.personId, r.cat.id, { factExpr: x })} /></Comment></span>
							{/each}
							<span class="r num tn">{sum(val === 'plan' ? plans : facts) ? fmt(sum(val === 'plan' ? plans : facts), i18n.locale) : ''}</span>
							<span class="r num tw {sign(sum(plans) - sum(facts))}">{sum(plans) || sum(facts) ? fmt(sum(plans) - sum(facts), i18n.locale, { sign: true }) : ''}</span>
							<button class="icon" aria-label="{t('cat.more')}: {r.cat.name}" onclick={() => (more = r.cat)}><Ellipsis size={16} /></button>
						</div>
						{#if openParts.includes(r.cat.id)}{@render parts(r.cat, frames.map((f) => f.personId), 'bg')}{/if}
					{/each}
				</div>
			{/each}
			<div class="bg total">
				<span>{t('frame.total')}</span>
				{#each frames as f (f.personId)}<span class="r num pc">{fmt(f.plan, i18n.locale)}</span>{/each}
				{#each frames as f (f.personId)}<span class="r num fc">{fmt(f.fact, i18n.locale)}</span>{/each}
				<span class="r num tn">{fmt(sum(frames.map((f) => (val === 'plan' ? f.plan : f.fact))), i18n.locale)}</span>
				<span class="r num tw {sign(sum(frames.map((f) => f.plan - f.fact)))}">{fmt(sum(frames.map((f) => f.plan - f.fact)), i18n.locale, { sign: true })}</span>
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
	<MonthNav month={ui.month} onGo={load} />
</div>

{#if problem}<p class="error" role="alert">{problem}</p>{/if}

{#if data}
	<ViewSwitch people={data.people} />
	{#if data.categories.length}
		<div class="toolsrow">
			<label class="used"><input type="checkbox" checked={onlyUsed} onchange={toggleUsed} /> {t('frame.onlyUsed')}</label>
			{#if notNowCount || showAll}<button class="allbtn" class:on={showAll} aria-pressed={showAll} onclick={toggleAll}>{t('cat.all')}{#if notNowCount && !showAll}&nbsp;· {notNowCount}{/if}</button>{/if}
			{#if data.planMonths.length}<button class="allbtn" onclick={() => ((takeFrom = data!.planMonths.find((m) => m < ui.month) ?? data!.planMonths[0]), (takeReplace = false), (taking = true))}>{t('frame.take')}</button>{/if}
			<span class="modes">
				<button class:on={mode === 'pick'} aria-pressed={mode === 'pick'} onclick={() => setMode('pick')}>{t('cat.pick')}</button>
				<button class:on={mode === 'sort'} aria-pressed={mode === 'sort'} onclick={() => setMode('sort')}>{t('cat.sort')}</button>
				<HelpIcon topic="categories.edit" size={16} />
			</span>
			{#if jumpGroups.length}<button class="foldall" onclick={foldAll}>{jumpGroups.every((g) => closed.includes(String(g.id))) ? t('fold.open') : t('fold.close')}</button>{/if}
		</div>
		{#if mode === 'pick'}
			<div class="pickbar">
				<span>{t('cat.picked')}: <b>{picked.length}</b></span>
				<button class="del" disabled={!picked.length} onclick={removePicked}><Trash2 size={15} /> {t('cat.remove')}</button>
				<button onclick={() => setMode('pick')}>{t('cancel')}</button>
			</div>
		{:else if mode === 'sort'}
			<p class="note sorthint">{t('cat.sort.hint')}</p>
		{/if}
		{#if dueLeft.length}
			<div class="strip">
				<span class="muted">{t('frame.due')} <HelpIcon topic="categories.due" size={15} /></span>
				{#each dueLeft as g (g.goalId)}
					<button style:--c={tint(person(g.personId))} onclick={() => takeDue(g)}><span class="dot"></span>{g.name} · <Money value={g.amount} cents="auto" /> <b>+</b></button>
				{/each}
			</div>
		{/if}
		{#if usedTags.length}
			<div class="strip">
				<HelpIcon topic="categories.tags" size={15} />
				{#each usedTags as tg (tg.id)}
					{@const sm = tagSum(tg.id)}
					<button class:on={onlyTag === tg.id} onclick={() => (onlyTag = onlyTag === tg.id ? null : tg.id)}>#{tg.name} {#if sm.fact}<Money value={sm.fact} cents="none" />{:else if sm.plan}<small>{t('frame.plan')}</small> <Money value={sm.plan} cents="none" />{/if}</button>
				{/each}
			</div>
		{/if}
		{#if jumpGroups.length > 1}
			<nav class="jump" aria-label={t('frame.jump')}>
				<HelpIcon topic="frame.jump" size={16} />
				{#each jumpGroups as g (g.id)}
					<button onclick={() => jump(g.id)}>{g.name}</button>
				{/each}
			</nav>
		{/if}
	{/if}
	<section class="card inc">
		<header>
			<h2>{t('frame.incomes')} <HelpIcon topic="frame.incomes" /></h2>
			<b><Money value={shownPeople.reduce((n, p) => n + incomesOf(p.id).reduce((k, l) => k + (l.amount ?? 0), 0), 0)} /></b>
		</header>
		{#each shownPeople as p (p.id)}
			<div class="incp" style:--c={tint(p)}>
				{#if shownPeople.length > 1}<p class="incwho"><span class="dot"></span>{p.name}</p>{/if}
				{#each incomesOf(p.id) as l (l.id)}
					<div class="irow">
						<input class="name" data-income={l.id} value={l.label} maxlength="80" placeholder={t('frame.income.name')} aria-label={t('frame.income.name')} onchange={(e) => income({ action: 'edit', id: l.id, label: e.currentTarget.value }).then((err) => (problem = err))} />
						<AmountInput col="inc-{p.id}" label="{t('frame.incomes')}: {l.label}" value={l.amount} expr={l.expr} onCommit={(x) => income({ action: 'edit', id: l.id, expr: x })} />
						<button class="icon" aria-label="{t('line.delete')}: {l.label}" onclick={() => income({ action: 'delete', id: l.id }).then((err) => (problem = err))}><X size={14} /></button>
					</div>
				{/each}
				<button class="addinc" onclick={() => income({ action: 'add', month: ui.month, personId: p.id, section: 'income' }).then((err) => (problem = err))}><Plus size={14} /> {t('frame.income.add')}</button>
			</div>
		{/each}
	</section>
	{#if ui.view === 'all'}
		<section class="card">
			<h2>{t('frame.family')}</h2>
			{@render money(family, false, (data?.money ?? []).reduce((s, m) => s + m.future, 0))}
		</section>
	{/if}
	{#if ui.view === 'all' && settlement && data.categories.length}
		{@const st = settlement}
		{@const [a, b] = data.people}
		<section class="card">
			<h2><Users size={18} /> {t('shared.title')} <HelpIcon topic="shared.settle" /></h2>
			{#if !anyShared}
				<p class="note">{t('shared.hint')}</p>
			{:else}
				<dl class="sum">
					<div><dt>{t('shared.total')}</dt><dd class="num">{fmt(st.total, i18n.locale)}</dd></div>
					{#each [a, b] as p, i (p.id)}
						<div class="sep"><dt><span class="dot" style:--c={tint(p)}></span> {p.name}: {t('shared.paid')}</dt><dd class="num">{fmt(st.paid[i], i18n.locale)} <small>· {t('shared.share')} {fmt(st.shares[i], i18n.locale)}</small></dd></div>
					{/each}
				</dl>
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
			{/if}
		</section>
	{/if}
	{#if ui.view === 'all' && frames.length > 1}
		{@render both()}
	{:else}
		<div class="blocks">
			{#each shown as f (f.personId)}{@render block(f)}{/each}
		</div>
	{/if}
{/if}

{#if taking && data}
	<div class="backdrop" role="presentation" onclick={() => (taking = false)}></div>
	<div class="sheet" role="dialog" aria-label={t('frame.take')}>
		<header><b>{t('frame.take')} <HelpIcon topic="frame.take" size={16} /></b><button class="link" onclick={() => (taking = false)}>{t('cancel')}</button></header>
		<label class="lbl" for="takefrom">{t('frame.take.from')}</label>
		<select id="takefrom" bind:value={takeFrom}>
			{#each data.planMonths as m (m)}<option value={m}>{monthName(m)}</option>{/each}
		</select>
		<label class="check"><input type="checkbox" bind:checked={takeReplace} /> {t('frame.take.replace')}</label>
		<p class="note">{takeReplace ? t('frame.take.hint.replace') : t('frame.take.hint.fill')} {ui.view === 'all' ? t('frame.take.both') : `${t('frame.take.one')} ${person(ui.view as number)?.name}.`}</p>
		<button class="primary" onclick={takePlan}>{t('frame.take.go')} {monthName(ui.month)}</button>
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
		<label class="check"><input type="checkbox" checked={shared(c)} disabled={byGroup(c)} onchange={(e) => change({ shared: e.currentTarget.checked })} /> {byGroup(c) ? t('cat.shared.byGroup') : t('cat.shared')}</label>
		{#if !c.isGroup}
			<button class="pill" onclick={() => (openParts.includes(c.id) || toggleParts(c.id), (more = null))}>{t('cat.tagsplit')}</button>
			<label class="lbl" for="ctags">{t('plan.tagsLabel')}</label>
			<input id="ctags" list="cattags" autocomplete="off" placeholder={t('plan.tagAdd')} value={tagsOf(c).map(tagName).join(' ')} onchange={(e) => change({ tags: e.currentTarget.value.split(/[\s,]+/).map((x) => x.replace(/^#/, '')).filter(Boolean) })} />
			<datalist id="cattags">{#each data?.tags ?? [] as tg (tg.id)}<option value={tg.name}></option>{/each}</datalist>
			{#if (data?.people.length ?? 0) > 1 && cellsOf(c.id).some((x) => x.plan)}
				<button class="pill" onclick={() => act({ action: 'half', categoryId: c.id })}>{t('cat.half')}</button>
			{/if}
			{#if planned(c.id).length}
				<button class="pill" onclick={() => switchOff(c.id)}>{manualOff(c.id) ? t('cat.off.on') : t('cat.off.do')}</button>
				<p class="note">{t('cat.off.hint')}</p>
			{/if}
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
	.ev {
		flex: none;
		padding: 0 6px;
		border-radius: 999px;
		background: var(--surface-2);
		color: var(--muted);
		font-size: 11px;
		white-space: nowrap;
	}
	.toolsrow {
		flex-wrap: wrap;
	}
	.modes {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		margin-inline-start: auto;
	}
	.allbtn,
	.modes button,
	.pickbar button {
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
	.allbtn.on,
	.modes button.on {
		border-color: var(--text);
		background: var(--text);
		color: var(--bg);
		font-weight: 600;
	}
	.pickbar {
		position: sticky;
		top: 0;
		z-index: 6;
		display: flex;
		align-items: center;
		gap: 8px;
		margin: 0 -12px 8px;
		padding: 8px 12px;
		background: var(--bg);
	}
	.pickbar span {
		flex: 1;
	}
	.pickbar .del {
		border-color: var(--down);
		color: var(--down);
		font-weight: 600;
	}
	.pickbar .del:disabled {
		opacity: 0.4;
	}
	.sorthint {
		margin: 0 0 8px;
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
	.bothb {
		max-width: 740px;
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
	.bothb .bg.row > .icon {
		grid-column: auto;
		grid-row: auto;
		justify-self: end;
	}
	.bothb .bg > .ncell {
		grid-column: auto;
		grid-row: auto;
	}
	/* a phone has room for two people in one of the two — the plan or the fact — and their sum */
	@media (max-width: 760px) {
		/* a category's name takes a line of its own: under it — one number for each of the two and their sum */
		.bg {
			grid-template-columns: 1fr 1fr 1fr 26px;
		}
		.bothb .bg > .ncell,
		.bg.total > span:first-child {
			grid-column: 1 / 4;
			grid-row: 1;
		}
		.bothb .bg.row > .icon,
		.bothb .bg > .gtools {
			grid-column: 4;
			grid-row: 1;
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
	.toolsrow {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
	}
	.foldall {
		min-height: 32px;
		padding: 0 4px;
		border: none;
		background: none;
		color: var(--muted);
		font-size: 13px;
		text-decoration: underline;
		cursor: pointer;
	}
	/* the groups' names in one row that stays at the top: a tap leads to the group and opens it */
	.jump {
		position: sticky;
		top: 0;
		z-index: 5;
		display: flex;
		align-items: center;
		gap: 6px;
		margin: 0 -12px 12px;
		padding: 8px 12px;
		overflow-x: auto;
		background: var(--bg);
		scrollbar-width: none;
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
	/* the family's expense: a small sign by the name */
	.sh {
		flex: none;
		display: inline-flex;
		padding-inline: 2px 6px;
		color: var(--muted);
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
	.used {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		margin: 0 0 10px;
		font-size: 13px;
		color: var(--muted);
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
</style>
