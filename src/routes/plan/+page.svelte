<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { replaceState } from '$app/navigation';
	import Plus from '@lucide/svelte/icons/plus';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import Ellipsis from '@lucide/svelte/icons/ellipsis';
	import Repeat from '@lucide/svelte/icons/repeat';
	import Check from '@lucide/svelte/icons/check';
	import PiggyBank from '@lucide/svelte/icons/piggy-bank';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import X from '@lucide/svelte/icons/x';
	import GripVertical from '@lucide/svelte/icons/grip-vertical';
	import HelpIcon from '#lib/help/HelpIcon.svelte';
	import MonthNav from '#lib/MonthNav.svelte';
	import Money from '#lib/Money.svelte';
	import MoneyInput from '#lib/MoneyInput.svelte';
	import { api, ui } from '#lib/ui.svelte.js';
	import { isMonth } from '#lib/money.js';
	import { planSort, planTotals, sharesOf, SORTS, type PlanItem, type Sort } from '#lib/plan.js';
	import { byGroup, foldStore, groupOf, NO_GROUP, pathOf } from '#lib/groups.js';
	import { tagSums, type Tag } from '#lib/tags.js';
	import type { Category } from '#lib/frame.js';
	import { colorOf } from '#lib/palette.js';
	import { i18n, monthName, t, type Key } from '#lib/i18n.svelte.js';

	/**
	 * The month's planner in two steps (owner 2.12.2026: «нужно собрать сначала расходы, а потом разделить оплату на
	 * двоих; каждый возьмёт свою часть; это сделает каждому баланс»): the expenses of a month are collected — under
	 * their groups, with tags — and then divided: halves, all of it to one, or a part to each. What each took is
	 * their part of the month, held against their balance.
	 */
	interface Person {
		id: number;
		name: string;
		color: string;
	}
	interface Data {
		month: string;
		people: Person[];
		items: PlanItem[];
		goals: { goalId: number; name: string; amount: number; personId: number }[];
		repeat: { month: string; items: PlanItem[] } | null;
		categories: Category[];
		tags: Tag[];
		balances: Record<number, number> | null;
		groupOrder: string[];
	}
	type Pick = number | 'split' | 'parts' | 'none';
	let month = $state(ui.month);
	let data = $state<Data | null>(null);
	let problem = $state<string | null>(null);
	let more = $state<PlanItem | null>(null);
	let note = $state('');
	let newTag = $state('');
	// the new expense: what, how much, under which group — who pays is the second step
	let name = $state('');
	let expr = $state('');
	let cat = $state<number | ''>('');
	// what of the list is shown: all, only the undivided, or one tag
	let only = $state<'all' | 'none' | number>('all');
	const folds = foldStore('plan');
	let closed = $state<string[]>([]);

	const ids = $derived(data?.people.map((p) => p.id) ?? []);
	const cats = $derived(data?.categories ?? []);
	const totals = $derived(planTotals(data?.items ?? [], ids));
	const sums = $derived(tagSums(data?.items ?? []));
	// the order: by hand (dragged), or by a measure; the groups follow — by hand, by their sums, by their names
	let sort = $state<Sort>('manual');
	const shown = $derived.by(() => {
		const list = (data?.items ?? []).filter((i) => only === 'all' || (only === 'none' ? i.who === 'none' : i.tags.includes(only)));
		// by hand the list stands as the items do: a drag moves them there before it is saved
		return sort === 'manual' ? list : list.sort(planSort(sort, i18n.locale));
	});
	const groups = $derived.by(() => {
		const gs = byGroup(shown, cats);
		const last = (k: string) => Number(k === NO_GROUP);
		if (sort === 'amount') return gs.sort((a, b) => last(a.key) - last(b.key) || b.total - a.total);
		if (sort === 'name') return gs.sort((a, b) => last(a.key) - last(b.key) || a.name.localeCompare(b.name, i18n.locale));
		const at = (k: string) => {
			const i = (data?.groupOrder ?? []).indexOf(k);
			return i < 0 ? 1e6 + last(k) : i;
		};
		return gs.sort((a, b) => at(a.key) - at(b.key));
	});
	const canDrag = $derived(sort === 'manual' && only === 'all');
	function setSort(v: Sort) {
		sort = v;
		try {
			localStorage.setItem('finances-plan-sort', v);
		} catch {
			/* ignore */
		}
	}

	// ── dragging: a row within its group or into another, a group among the groups ─────────────────────────
	const keyOf = (i: PlanItem) => groupOf(i.categoryId, cats)?.key ?? NO_GROUP;
	let drag = $state<{ kind: 'item' | 'group'; id: number | string; lastY: number; over: string | null } | null>(null);
	function grab(e: PointerEvent, kind: 'item' | 'group', id: number | string) {
		e.preventDefault();
		drag = { kind, id, lastY: e.clientY, over: null };
		document.body.style.userSelect = 'none';
		window.addEventListener('pointermove', move);
		window.addEventListener('pointerup', drop);
		window.addEventListener('pointercancel', drop);
	}
	function move(e: PointerEvent) {
		if (!drag || !data) return;
		const down = e.clientY > drag.lastY;
		drag.lastY = e.clientY;
		if (e.clientY < 90) window.scrollBy(0, -14);
		else if (e.clientY > window.innerHeight - 90) window.scrollBy(0, 14);
		const el = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
		const sec = el?.closest<HTMLElement>('[data-group]');
		if (!sec) return;
		const passed = (r: DOMRect) => (down ? e.clientY > r.top + r.height / 2 : e.clientY < r.top + r.height / 2);
		if (drag.kind === 'group') {
			const key = sec.dataset.group!;
			if (key === drag.id || !passed(sec.getBoundingClientRect())) return;
			const order = groups.map((g) => g.key).filter((k) => k !== drag!.id);
			order.splice(order.indexOf(key) + (down ? 1 : 0), 0, drag.id as string);
			data.groupOrder = order;
			return;
		}
		const me = data.items.find((i) => i.id === drag!.id);
		if (!me) return;
		// over another group: it is marked, and takes the row when the finger lets go
		drag.over = sec.dataset.group !== keyOf(me) ? sec.dataset.group! : null;
		const row = el?.closest<HTMLElement>('[data-item]');
		const tid = row ? Number(row.dataset.item) : NaN;
		if (drag.over !== null || !row || tid === me.id || !passed(row.getBoundingClientRect())) return;
		const list = data.items.filter((i) => i.id !== me.id);
		list.splice(list.findIndex((i) => i.id === tid) + (down ? 1 : 0), 0, me);
		data.items = list;
	}
	async function drop() {
		window.removeEventListener('pointermove', move);
		window.removeEventListener('pointerup', drop);
		window.removeEventListener('pointercancel', drop);
		document.body.style.userSelect = '';
		const d = drag;
		drag = null;
		if (!d || !data) return;
		try {
			if (d.kind === 'group') return void (await api('/api/plan', { action: 'groups', keys: data.groupOrder }));
			if (d.over !== null) {
				// into the other group: under its own category of that name (the same person's tree first), at its end
				const me = data.items.find((i) => i.id === d.id)!;
				const tops = cats.filter((c) => c.parentId === null && c.name.trim().toLowerCase() === d.over);
				const mine = cats.find((c) => c.id === me.categoryId)?.personId;
				const categoryId = d.over === NO_GROUP ? null : ((tops.find((c) => c.personId === mine) ?? tops[0])?.id ?? null);
				data.items = [...data.items.filter((i) => i.id !== me.id), { ...me, categoryId }];
				await api('/api/plan', { action: 'edit', id: me.id, categoryId });
			}
			await api('/api/plan', { action: 'order', month, ids: data.items.map((i) => i.id) });
			problem = null;
		} catch (e) {
			problem = (e as Error).message;
			await load();
		}
	}
	const person = (id: number | null) => data?.people.find((p) => p.id === id);
	const tint = (p: Person | undefined) => (p ? colorOf(p.color)[ui.dark ? 'dark' : 'light'] : 'var(--muted)');
	const tagName = (id: number) => data?.tags.find((x) => x.id === id)?.name ?? '';
	/** the categories as a choice: each person's tree, a group and what stands in it */
	const tree = $derived(
		(data?.people ?? []).map((p) => {
			const mine = cats.filter((c) => c.personId === p.id);
			const top = mine.filter((c) => c.parentId === null);
			return { person: p, options: top.flatMap((g) => [{ id: g.id, label: g.name }, ...mine.filter((c) => c.parentId === g.id).map((c) => ({ id: c.id, label: `   ${c.name}` }))]) };
		})
	);

	async function load(m = month) {
		try {
			data = await api(`/api/plan?m=${m}`);
			month = ui.month = m;
			problem = null;
			if (typeof only === 'number' && !data!.tags.some((x) => x.id === only)) only = 'all';
			if (more) more = data!.items.find((i) => i.id === more!.id) ?? null;
			replaceState(`/plan?m=${m}`, {});
		} catch (e) {
			problem = (e as Error).message;
		}
	}
	onMount(() => {
		closed = folds.read();
		try {
			const v = localStorage.getItem('finances-plan-sort') as Sort | null;
			if (v && SORTS.includes(v)) sort = v;
		} catch {
			/* ignore */
		}
		const m = page.url.searchParams.get('m');
		load(isMonth(m) ? m : ui.month);
	});
	async function add(goalId?: number) {
		if (goalId === undefined && !name.trim() && !expr.trim()) return;
		try {
			await api('/api/plan', { action: 'add', month, ...(goalId === undefined ? { name, expr, categoryId: cat === '' ? null : cat } : { goalId }) });
			if (goalId === undefined) {
				name = expr = '';
				document.querySelector<HTMLInputElement>('#newname')?.focus();
			}
			await load();
		} catch (e) {
			problem = (e as Error).message;
		}
	}
	async function edit(id: number, patch: Record<string, unknown>): Promise<string | null> {
		try {
			const { item } = await api('/api/plan', { action: 'edit', id, ...patch });
			if (data) data.items = data.items.map((i) => (i.id === id ? item : i));
			if (more?.id === id) more = item;
			// a tag may be new, or the last of its kind may be gone
			if (patch.tags !== undefined || (typeof patch.name === 'string' && patch.name.includes('#'))) await load();
			return null;
		} catch (e) {
			return (e as Error).message;
		}
	}
	async function change(id: number, patch: Record<string, unknown>) {
		problem = await edit(id, patch);
	}
	async function remove(i: PlanItem) {
		try {
			await api('/api/plan', { action: 'delete', id: i.id });
			more = null;
			await load();
		} catch (e) {
			problem = (e as Error).message;
		}
	}
	async function takeRepeat() {
		try {
			data = await api('/api/plan', { action: 'repeat', month });
		} catch (e) {
			problem = (e as Error).message;
		}
	}
	const pickOf = (i: PlanItem): Pick => (i.who === 'person' ? (i.personId ?? 'none') : i.who);
	async function setWho(i: PlanItem, w: Pick) {
		// a tap on what is chosen takes it back: not divided
		if (pickOf(i) === w && w !== 'parts') return change(i.id, { who: 'none' });
		if (w === 'parts') {
			// each takes a part: it starts from halves, the first person's part is the one typed
			const half = sharesOf({ amount: i.amount, who: 'split', personId: null, share: null }, ids)[ids[0]] ?? 0;
			if (i.who !== 'parts') await change(i.id, { who: 'parts', personId: ids[0], shareExpr: String(half / 100) });
			return openMore(data?.items.find((x) => x.id === i.id) ?? i);
		}
		return change(i.id, typeof w === 'number' ? { who: 'person', personId: w } : { who: w });
	}
	function openMore(i: PlanItem) {
		more = i;
		note = i.note ?? '';
		newTag = '';
	}
	function addTag(i: PlanItem) {
		const names = newTag.split(/[\s,]+/).map((x) => x.replace(/^#/, '')).filter(Boolean);
		if (!names.length) return;
		newTag = '';
		return change(i.id, { tags: [...i.tags.map(tagName), ...names] });
	}
	const dropTag = (i: PlanItem, id: number) => change(i.id, { tags: i.tags.filter((x) => x !== id).map(tagName) });
	function fold(key: string) {
		closed = closed.includes(key) ? closed.filter((k) => k !== key) : [...closed, key];
		folds.write(closed);
	}
	function foldAll() {
		closed = groups.every((g) => closed.includes(g.key)) ? [] : groups.map((g) => g.key);
		folds.write(closed);
	}
</script>

{#snippet whoPick(i: PlanItem, small: boolean)}
	{@const v = pickOf(i)}
	<span class="who" class:small class:ask={v === 'none'} role="radiogroup" aria-label={t('plan.who')}>
		<button type="button" role="radio" aria-checked={v === 'split'} class:on={v === 'split'} onclick={() => setWho(i, 'split')} title={t('plan.split')}><span class="half"></span>{small ? '½' : t('plan.split')}</button>
		{#each data?.people ?? [] as p (p.id)}
			<button type="button" role="radio" aria-checked={v === p.id} class:on={v === p.id} style:--c={tint(p)} title={p.name} aria-label={p.name} onclick={() => setWho(i, p.id)}><span class="dot"></span>{small ? [...p.name][0] : p.name}</button>
		{/each}
		{#if ids.length === 2}<button type="button" role="radio" aria-checked={v === 'parts'} class:on={v === 'parts'} onclick={() => setWho(i, 'parts')} title={t('plan.parts')} aria-label={t('plan.parts')}>{small ? '÷' : t('plan.parts')}</button>{/if}
	</span>
{/snippet}

{#snippet catSelect(value: number | '' | null, onPick: (v: number | null) => void, id: string)}
	<select {id} value={value ?? ''} aria-label={t('plan.group')} onchange={(e) => onPick(e.currentTarget.value ? Number(e.currentTarget.value) : null)}>
		<option value="">{t('plan.nogroup')}</option>
		{#each tree as tr (tr.person.id)}
			{#if tr.options.length}<optgroup label={tr.person.name}>{#each tr.options as o (o.id)}<option value={o.id}>{o.label}</option>{/each}</optgroup>{/if}
		{/each}
	</select>
{/snippet}

{#snippet row(i: PlanItem)}
	{@const sh = sharesOf(i, ids)}
	<li class="item" class:done={i.done} class:sortable={canDrag} class:dragging={drag?.kind === 'item' && drag.id === i.id} data-item={i.id}>
		{#if canDrag}<span class="grip" role="button" tabindex="-1" aria-label="{t('plan.drag')}: {i.name}" title={t('plan.drag')} onpointerdown={(e) => grab(e, 'item', i.id)}><GripVertical size={16} /></span>{/if}
		<button class="check" role="checkbox" aria-checked={i.done} aria-label="{t('plan.paid')}: {i.name}" onclick={() => change(i.id, { done: !i.done })}>{#if i.done}<Check size={15} />{/if}</button>
		<input class="name" value={i.name} placeholder={t('plan.what')} aria-label={t('plan.what')} onchange={(e) => change(i.id, { name: e.currentTarget.value })} />
		<button class="more" aria-label="{t('plan.more')}: {i.name}" onclick={() => openMore(i)}><Ellipsis size={16} /></button>
		<div class="pay">
			{@render whoPick(i, true)}
			<span class="amount"><MoneyInput value={i.amount} expr={i.amountExpr} label="{t('plan.amount')}: {i.name}" col="plan" onCommit={(text) => edit(i.id, { expr: text })} /></span>
		</div>
		<p class="facts">
			{#if i.categoryId}<span>{pathOf(i.categoryId, cats)}</span>{/if}
			{#if i.day}<span class="num">{String(i.day).padStart(2, '0')}.{month.slice(5)}</span>{/if}
			{#if i.repeat}<span class="ic" title={t('plan.repeat')}><Repeat size={12} /></span>{/if}
			{#if i.goalId}<span class="ic" title={t('plan.fromGoals')}><PiggyBank size={12} /></span>{/if}
			{#each i.tags as tg (tg)}<button class="tag" onclick={() => (only = only === tg ? 'all' : tg)}>#{tagName(tg)}</button>{/each}
			{#if (i.who === 'split' || i.who === 'parts') && i.amount}
				<span class="each">{#each data?.people ?? [] as p, k (p.id)}{k ? ' · ' : ''}{p.name} <Money value={sh[p.id] ?? 0} cents="auto" />{/each}</span>
			{:else if i.who === 'none'}<span class="askline">{t('plan.undivided')}</span>{/if}
		</p>
	</li>
{/snippet}

<div class="head">
	<div>
		<h1>{t('plan.title')} <HelpIcon topic="plan.screen" /></h1>
		<p class="remind">{t('plan.remind')}</p>
	</div>
	<MonthNav {month} onGo={load} />
</div>

{#if problem}<p class="error" role="alert">{problem}</p>{/if}

{#if data}
	<section class="card sum">
		<div class="steps">
			<div class="step">
				<span class="n">1</span>
				<span class="lbl">{t('plan.collected')}</span>
				<b><Money value={totals.total} /></b>
				<small>{data.items.length} · {#if totals.paid}{t('plan.paid')} <Money value={totals.paid} cents="auto" />{:else}{t('plan.left')}{/if}</small>
			</div>
			<div class="step" class:warn={totals.undivided > 0}>
				<span class="n">2</span>
				<span class="lbl">{t('plan.divide')} <HelpIcon topic="plan.who" size={15} /></span>
				{#if totals.undivided}
					<b><Money value={totals.unassigned} /></b>
					<small><button class="linkish" onclick={() => (only = only === 'none' ? 'all' : 'none')}>{t('plan.undivided')}: {totals.undivided}</button></small>
				{:else}
					<b class="ok"><Check size={18} /></b>
					<small>{data.items.length ? t('plan.allDivided') : '—'}</small>
				{/if}
			</div>
		</div>
		<div class="tiles">
			{#each totals.people as p (p.id)}
				{@const who = person(p.id)}
				{@const bal = data.balances?.[p.id]}
				<div class="tile" style:--c={tint(who)}>
					<span class="lbl"><span class="dot"></span>{who?.name}</span>
					<b><Money value={p.total} /></b>
					<small>{#if p.paid}{t('plan.paid')} <Money value={p.paid} cents="auto" /> · {t('plan.left')} <Money value={p.left} cents="auto" />{:else}{t('plan.part')}{/if}</small>
					{#if bal !== undefined}<small class="after">{t('plan.balance')} <Money value={bal} sign cents="none" /> → <b><Money value={bal - p.left} sign tone cents="none" /></b></small>{/if}
				</div>
			{/each}
		</div>
		{#if totals.total > 0}
			<div class="bar" role="img" aria-label={totals.people.map((p) => `${person(p.id)?.name} ${Math.round((p.total / totals.total) * 100)}%`).join(', ')}>
				{#each totals.people.filter((p) => p.total > 0) as p (p.id)}<span style:flex-grow={p.total} style:background={tint(person(p.id))}></span>{/each}
				{#if totals.unassigned > 0}<span class="un" style:flex-grow={totals.unassigned}></span>{/if}
			</div>
		{/if}
		{#if data.balances}<p class="muted small">{t('plan.balanceHint')} <HelpIcon topic="plan.balance" size={15} /></p>{/if}
	</section>

	<form class="card new" onsubmit={(e) => (e.preventDefault(), add())}>
		<div class="fields">
			<input id="newname" bind:value={name} placeholder={t('plan.whatTag')} aria-label={t('plan.what')} maxlength="120" enterkeyhint="next" />
			<input class="num amt" bind:value={expr} placeholder={t('plan.amount')} aria-label={t('plan.amount')} inputmode="text" autocomplete="off" enterkeyhint="done" />
			<button class="primary" aria-label={t('plan.add')} title={t('plan.add')} disabled={!name.trim() && !expr.trim()}><Plus size={20} /></button>
		</div>
		<div class="under">{@render catSelect(cat, (v) => (cat = v ?? ''), 'newcat')}</div>
	</form>

	{#if data.goals.length || data.repeat}
		<div class="bring">
			<span class="muted small">{t('plan.bring')} <HelpIcon topic="plan.bring" size={16} /></span>
			{#if data.repeat}<button onclick={takeRepeat}><Repeat size={14} /> {t('plan.repeatFrom')} {monthName(data.repeat.month)} · {data.repeat.items.length}</button>{/if}
			{#each data.goals as g (g.goalId)}
				<button style:--c={tint(person(g.personId))} onclick={() => add(g.goalId)}><span class="dot"></span>{g.name} · <Money value={g.amount} cents="auto" /></button>
			{/each}
		</div>
	{/if}

	{#if data.items.length}
		<div class="tools">
			<div class="filters">
				<button class:on={only === 'all'} onclick={() => (only = 'all')}>{t('plan.all')}</button>
				{#if totals.undivided}<button class="warnchip" class:on={only === 'none'} onclick={() => (only = only === 'none' ? 'all' : 'none')}>{t('plan.undivided')} · {totals.undivided}</button>{/if}
				{#each data.tags.filter((x) => sums.has(x.id)) as tg (tg.id)}
					<button class:on={only === tg.id} onclick={() => (only = only === tg.id ? 'all' : tg.id)}>#{tg.name} <Money value={sums.get(tg.id) ?? 0} cents="none" /></button>
				{/each}
				<HelpIcon topic="plan.tags" size={16} />
			</div>
			<span class="sortbox">
				<select value={sort} aria-label={t('plan.sort')} onchange={(e) => setSort(e.currentTarget.value as Sort)}>
					{#each SORTS as m (m)}<option value={m}>{t(`sort.${m}` as Key)}</option>{/each}
				</select>
				<HelpIcon topic="plan.order" size={16} />
			</span>
			<button class="foldall" onclick={foldAll}>{groups.every((g) => closed.includes(g.key)) ? t('fold.open') : t('fold.close')}</button>
		</div>
		{#each groups as g (g.key)}
			{@const shut = closed.includes(g.key)}
			<section class="card list" class:shut data-group={g.key} class:dragging={drag?.kind === 'group' && drag.id === g.key} class:target={drag?.over === g.key}>
				<div class="grow">
					{#if canDrag && groups.length > 1}<span class="grip" role="button" tabindex="-1" aria-label="{t('plan.drag')}: {g.name || t('plan.nogroup')}" title={t('plan.drag')} onpointerdown={(e) => grab(e, 'group', g.key)}><GripVertical size={16} /></span>{/if}
					<button class="ghead" aria-expanded={!shut} onclick={() => fold(g.key)}>
						<span class="chev"><ChevronDown size={16} /></span>
						<span class="gname">{g.name || t('plan.nogroup')} <small>{g.items.length}</small></span>
						<b><Money value={g.total} /></b>
					</button>
				</div>
				{#if !shut}
					<ul>{#each g.items as i (i.id)}{@render row(i)}{/each}</ul>
				{/if}
			</section>
		{/each}
		{#if !shown.length}<p class="muted empty">{t('plan.nothing')}</p>{/if}
	{:else}
		<p class="muted empty">{t('plan.empty')}</p>
	{/if}
{/if}

{#if more}
	{@const i = more}
	{@const sh = sharesOf(i, ids)}
	<div class="backdrop" role="presentation" onclick={() => (more = null)}></div>
	<div class="sheet" role="dialog" aria-label={i.name || t('plan.more')}>
		<header><b>{i.name || t('plan.more')}</b><button class="link" onclick={() => (more = null)}>{t('done')}</button></header>
		<p class="lbl">{t('plan.who')}</p>
		{@render whoPick(i, false)}
		{#if i.who === 'parts'}
			<div class="parts">
				{#each data?.people ?? [] as p (p.id)}
					<label style:--c={tint(p)}><span><span class="dot"></span>{p.name}</span>
						<input class="num" inputmode="text" autocomplete="off" value={i.personId === p.id ? (i.shareExpr ?? '') : String((sh[p.id] ?? 0) / 100)} onchange={(e) => change(i.id, { who: 'parts', personId: p.id, shareExpr: e.currentTarget.value })} />
					</label>
				{/each}
			</div>
			<p class="muted small">{t('plan.partsHint')}</p>
		{/if}
		<label class="lbl" for="pcat">{t('plan.group')}</label>
		{@render catSelect(i.categoryId, (v) => change(i.id, { categoryId: v }), 'pcat')}
		<p class="lbl">{t('plan.tagsLabel')}</p>
		<div class="tagrow">
			{#each i.tags as tg (tg)}<span class="tag on">#{tagName(tg)}<button aria-label="{t('line.delete')}: {tagName(tg)}" onclick={() => dropTag(i, tg)}><X size={12} /></button></span>{/each}
			<input list="alltags" bind:value={newTag} placeholder={t('plan.tagAdd')} aria-label={t('plan.tagAdd')} onkeydown={(e) => e.key === 'Enter' && (e.preventDefault(), addTag(i))} onchange={() => addTag(i)} />
			<datalist id="alltags">{#each data?.tags ?? [] as tg (tg.id)}<option value={tg.name}></option>{/each}</datalist>
		</div>
		<div class="two">
			<label><span class="lbl">{t('plan.day')}</span><input class="num" inputmode="numeric" value={i.day ?? ''} placeholder="—" onchange={(e) => change(i.id, { day: e.currentTarget.value.trim() })} /></label>
			<label class="checkline"><input type="checkbox" checked={i.repeat} onchange={(e) => change(i.id, { repeat: e.currentTarget.checked })} /> {t('plan.repeat')}</label>
		</div>
		<label class="lbl" for="pnote">{t('line.note')}</label>
		<textarea id="pnote" rows="2" bind:value={note} onchange={() => change(i.id, { note })}></textarea>
		<button class="danger" onclick={() => remove(i)}><Trash2 size={16} /> {t('line.delete')}</button>
	</div>
{/if}

<style>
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
	.card {
		margin-bottom: 12px;
		padding: 14px 16px;
		border-radius: var(--r);
		background: var(--surface);
	}
	.muted {
		color: var(--muted);
	}
	.small {
		margin: 8px 0 0;
		font-size: 13px;
	}
	.error {
		padding: 8px 12px;
		border-radius: 10px;
		background: var(--surface);
		color: var(--down);
	}
	.dot {
		flex: none;
		display: inline-block;
		width: 9px;
		height: 9px;
		border-radius: 50%;
		background: var(--c);
	}
	/* the two steps: what is collected, and what of it is still nobody's */
	.steps,
	.tiles {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 8px;
	}
	.tiles {
		margin-top: 8px;
	}
	.step,
	.tile {
		display: flex;
		flex-direction: column;
		gap: 2px;
		min-width: 0;
		padding: 10px;
		border-radius: 10px;
		background: var(--bg);
	}
	.step {
		position: relative;
		padding-inline-start: 38px;
	}
	.step .n {
		position: absolute;
		inset-inline-start: 10px;
		top: 10px;
		width: 20px;
		height: 20px;
		border-radius: 50%;
		background: var(--surface-2);
		font-size: 12px;
		font-weight: 700;
		line-height: 20px;
		text-align: center;
	}
	.step.warn {
		box-shadow: inset 0 0 0 1.5px #c98500;
	}
	.step.warn .n {
		background: #c98500;
		color: #fff;
	}
	.tile {
		border-top: 3px solid var(--c, var(--line));
	}
	.step .lbl,
	.tile .lbl {
		display: flex;
		align-items: center;
		gap: 6px;
		overflow: hidden;
		font-size: 13px;
		font-weight: 600;
		white-space: nowrap;
	}
	.step b,
	.tile b {
		font-size: 18px;
		font-weight: 800;
		letter-spacing: -0.01em;
	}
	.step b.ok {
		display: inline-flex;
		color: var(--up);
	}
	.step small,
	.tile small {
		font-size: 11px;
		color: var(--muted);
	}
	.tile .after {
		margin-top: 4px;
		padding-top: 4px;
		border-top: 1px solid var(--line);
	}
	.tile .after b {
		font-size: 12px;
	}
	.linkish {
		padding: 0;
		border: none;
		background: none;
		color: inherit;
		font: inherit;
		text-decoration: underline;
		cursor: pointer;
	}
	.bar {
		display: flex;
		gap: 2px;
		height: 8px;
		margin-top: 12px;
	}
	.bar span {
		flex-basis: 0;
		min-width: 3px;
		border-radius: 4px;
	}
	.bar .un {
		background: repeating-linear-gradient(135deg, var(--line) 0 4px, transparent 4px 8px);
		box-shadow: inset 0 0 0 1px var(--line);
	}
	.new .fields {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 6.6em 44px;
		gap: 8px;
	}
	.new .under {
		margin-top: 8px;
	}
	.new input,
	select,
	.sheet input:not([type='checkbox']),
	.sheet textarea {
		box-sizing: border-box;
		width: 100%;
		min-width: 0;
		min-height: 42px;
		padding: 0 10px;
		border: 1px solid var(--line);
		border-radius: 10px;
		background: var(--bg);
	}
	.sheet textarea {
		padding: 8px 10px;
	}
	.new .amt {
		text-align: right;
		font-weight: 600;
	}
	.primary {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-height: 42px;
		padding: 0;
		border: none;
		border-radius: 10px;
		background: var(--accent);
		color: var(--accent-text);
		cursor: pointer;
	}
	.primary:disabled {
		opacity: 0.4;
	}
	/* who pays: halves, one of the two, or a part to each — one tap; nobody yet — the buttons wait, dashed */
	.who {
		display: inline-flex;
		flex-wrap: wrap;
		gap: 4px;
		min-width: 0;
	}
	.who button {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-height: 36px;
		padding: 0 12px;
		border: 1px solid var(--line);
		border-radius: 999px;
		background: none;
		white-space: nowrap;
		cursor: pointer;
	}
	.who button.on {
		border-color: var(--c, var(--text));
		background: color-mix(in srgb, var(--c, var(--text)) 14%, transparent);
		font-weight: 700;
	}
	.who.small {
		flex-wrap: nowrap;
		overflow: hidden;
	}
	.who.small button {
		min-height: 28px;
		padding: 0 7px;
		font-size: 12px;
		color: var(--muted);
	}
	.who.small button.on {
		color: var(--text);
	}
	.who.small:not(.ask) button:not(.on) {
		border-color: transparent;
	}
	.who.ask button {
		border-style: dashed;
		border-color: #c98500;
	}
	.half {
		width: 10px;
		height: 10px;
		border-radius: 50%;
		border: 1.5px solid currentColor;
		background: linear-gradient(90deg, currentColor 50%, transparent 50%);
	}
	.bring,
	.filters {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px;
	}
	.bring {
		margin: 0 2px 12px;
	}
	.bring .small {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		margin: 0;
	}
	.bring button,
	.filters button {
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
	.bring button {
		border-style: dashed;
	}
	.filters button.on {
		border-color: var(--text);
		background: var(--text);
		color: var(--bg);
		font-weight: 600;
	}
	.filters .warnchip:not(.on) {
		border-color: #c98500;
	}
	.tools {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		margin: 0 2px 10px;
	}
	.filters {
		flex-basis: 100%;
	}
	.sortbox {
		display: inline-flex;
		align-items: center;
		gap: 6px;
	}
	.sortbox select {
		width: auto;
		min-height: 34px;
		padding: 0 8px;
		background: var(--surface);
		font-size: 13px;
	}
	/* the handle a row or a group is dragged by: a finger on it does not scroll the page */
	.grip {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 22px;
		height: 36px;
		color: var(--muted);
		cursor: grab;
		touch-action: none;
	}
	.grow {
		display: flex;
		align-items: center;
		gap: 2px;
	}
	.grow .ghead {
		flex: 1;
	}
	.item.sortable {
		grid-template-columns: 22px 28px minmax(0, 1fr) 26px;
	}
	.item.sortable .pay,
	.item.sortable .facts {
		grid-column: 3 / 5;
	}
	.dragging {
		position: relative;
		z-index: 2;
		background: var(--surface);
		box-shadow: 0 6px 20px rgb(0 0 0 / 0.18);
		border-radius: 10px;
	}
	.list.target {
		box-shadow: inset 0 0 0 2px var(--accent);
	}
	.foldall {
		flex: none;
		min-height: 32px;
		padding: 0 4px;
		border: none;
		background: none;
		color: var(--muted);
		font-size: 13px;
		text-decoration: underline;
		cursor: pointer;
	}
	.list {
		padding-block: 4px;
	}
	.list.shut {
		padding-block: 0;
	}
	.ghead {
		display: grid;
		grid-template-columns: 18px minmax(0, 1fr) auto;
		align-items: center;
		gap: 6px;
		width: 100%;
		min-height: 44px;
		padding: 0;
		border: none;
		background: none;
		text-align: start;
		cursor: pointer;
	}
	.ghead b {
		direction: ltr;
	}
	.gname {
		overflow: hidden;
		font-weight: 700;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.gname small {
		margin-inline-start: 4px;
		font-weight: 400;
		color: var(--muted);
	}
	.chev {
		display: inline-flex;
		color: var(--muted);
		transition: transform 0.15s;
	}
	.shut .chev {
		transform: rotate(-90deg);
	}
	:global([dir='rtl']) .shut .chev {
		transform: rotate(90deg);
	}
	ul {
		margin: 0;
		padding: 0;
		list-style: none;
		border-top: 1px solid var(--line);
	}
	.item {
		display: grid;
		grid-template-columns: 28px minmax(0, 1fr) 26px;
		align-items: center;
		gap: 0 4px;
		padding: 6px 0 8px;
		border-bottom: 1px solid color-mix(in srgb, var(--line) 55%, transparent);
	}
	.item:last-child {
		border-bottom: none;
	}
	.check {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 22px;
		height: 22px;
		padding: 0;
		border: 1.5px solid var(--muted);
		border-radius: 7px;
		background: none;
		cursor: pointer;
	}
	.check[aria-checked='true'] {
		border-color: var(--up);
		background: var(--up);
		color: #fff;
	}
	.name {
		box-sizing: border-box;
		width: 100%;
		min-width: 0;
		min-height: 34px;
		padding: 0 6px;
		border: 1px solid transparent;
		border-radius: 8px;
		background: none;
		font-size: 16px;
		font-weight: 500;
		text-overflow: ellipsis;
	}
	.name:hover {
		border-color: var(--line);
	}
	.name:focus {
		outline: none;
		border-color: var(--text);
		background: var(--bg);
	}
	.item.done .name {
		color: var(--muted);
		text-decoration: line-through;
	}
	.item.done :global(.show) {
		color: var(--muted);
	}
	.more {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 26px;
		height: 32px;
		padding: 0;
		border: none;
		background: none;
		color: var(--muted);
		cursor: pointer;
	}
	.pay {
		grid-column: 2 / 4;
		display: grid;
		grid-template-columns: minmax(0, 1fr) 6.8em;
		align-items: center;
		gap: 4px;
	}
	.amount {
		font-size: 17px;
	}
	.facts {
		grid-column: 2 / 4;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 4px 10px;
		margin: 2px 0 0;
		padding-inline-start: 4px;
		font-size: 12px;
		color: var(--muted);
	}
	.askline {
		color: #a66d00;
	}
	.ic {
		display: inline-flex;
	}
	.each {
		white-space: nowrap;
	}
	.tag {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		padding: 1px 8px;
		border: none;
		border-radius: 999px;
		background: var(--surface-2);
		color: var(--text);
		font-size: 12px;
		cursor: pointer;
	}
	.tag.on {
		min-height: 30px;
		font-size: 13px;
	}
	.tag button {
		display: inline-flex;
		padding: 2px;
		border: none;
		background: none;
		color: var(--muted);
		cursor: pointer;
	}
	.tagrow {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px;
	}
	.tagrow input {
		flex: 1;
		min-width: 120px;
	}
	.parts,
	.two {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 8px;
		align-items: end;
	}
	.parts label,
	.two label {
		display: flex;
		flex-direction: column;
		gap: 4px;
		font-size: 13px;
	}
	.parts label span {
		display: inline-flex;
		align-items: center;
		gap: 6px;
	}
	.parts input {
		text-align: right;
		font-weight: 600;
	}
	.empty {
		margin: 24px 0;
		text-align: center;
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
		max-height: 88vh;
		margin: 0 auto;
		display: flex;
		flex-direction: column;
		gap: 8px;
		padding: 10px 16px calc(env(safe-area-inset-bottom) + 16px);
		border-radius: 16px 16px 0 0;
		background: var(--surface);
		box-shadow: 0 -10px 30px rgb(0 0 0 / 0.2);
		overflow-y: auto;
	}
	.sheet header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		min-height: 40px;
	}
	.link {
		border: none;
		background: none;
		font-weight: 600;
		cursor: pointer;
	}
	.lbl {
		margin: 6px 0 0;
		font-size: 13px;
		color: var(--muted);
	}
	.two .checkline {
		flex-direction: row;
		align-items: center;
		gap: 8px;
		min-height: 42px;
		font-size: 14px;
	}
	.danger {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 6px;
		min-height: 44px;
		margin-top: 6px;
		border: none;
		background: none;
		color: var(--down);
		cursor: pointer;
	}
	@media (max-width: 420px) {
		.step b,
		.tile b {
			font-size: 16px;
		}
	}
</style>
