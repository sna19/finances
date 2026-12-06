<script lang="ts">
	import { onMount } from 'svelte';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import CalendarClock from '@lucide/svelte/icons/calendar-clock';
	import { byGroup, foldStore, pathOf } from '#lib/groups.js';
	import { tagSums, type Tag } from '#lib/tags.js';
	import type { Category, Cell, Installment } from '#lib/frame.js';
	import { loadColor, loadLevel, templateLoad, type Template } from '#lib/template.js';
	import Money from '#lib/Money.svelte';
	import Comment from '#lib/Comment.svelte';
	import Plus from '@lucide/svelte/icons/plus';
	import Check from '@lucide/svelte/icons/check';
	import Repeat from '@lucide/svelte/icons/repeat';
	import GripVertical from '@lucide/svelte/icons/grip-vertical';
	import Ellipsis from '@lucide/svelte/icons/ellipsis';
	import Pencil from '@lucide/svelte/icons/pencil';
	import NotebookPen from '@lucide/svelte/icons/notebook-pen';
	import { openDiary } from '#lib/diary.svelte.js';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import ViewSwitch from '#lib/ViewSwitch.svelte';
	import DealsList from '#lib/DealsList.svelte';
	import type { Deal } from '#lib/installments.js';
	import HelpIcon from '#lib/help/HelpIcon.svelte';
	import { foldable } from '#lib/fold.js';
	import { dated, goalsTotal, planOf, type Goal, type GoalPlan, type GoalsTotal } from '#lib/goals.js';
	import { addMonths, fmt } from '#lib/money.js';
	import { colorOf } from '#lib/palette.js';
	import { i18n, monthName, t } from '#lib/i18n.svelte.js';
	import { api, ui } from '#lib/ui.svelte.js';

	/**
	 * Stage 4 — future expenses: what comes once a year or by a date, month by month for the year ahead, and how
	 * much to set aside a month so that each is there in time. One tap a month marks the contribution as set aside.
	 */
	interface Person {
		id: number;
		name: string;
		color: string;
	}
	let data = $state<{ people: Person[]; goals: Goal[]; categories: Category[]; tags: Tag[]; installments?: Installment[]; deals?: Deal[] } | null>(null);
	// 2.12.2026: the list folds — by the month an expense is due, or by the group of its category; one tag at a time
	let mode = $state<'all' | 'month' | 'group' | 'tiles'>('all');
	/** the tile chosen in the year of tiles: its expenses stand under the tiles */
	let picked = $state<string | null>(null);
	let only = $state<number | null>(null);
	const folds = foldStore('future');
	let closed = $state<string[]>([]);
	const cats = $derived(data?.categories ?? []);
	const tagName = (id: number) => data?.tags.find((x) => x.id === id)?.name ?? '';
	const sums = $derived(tagSums(data?.goals ?? []));
	function setMode(m: 'all' | 'month' | 'group' | 'tiles') {
		mode = m;
		try {
			localStorage.setItem('finances-future-mode', m);
		} catch {
			/* ignore */
		}
	}
	interface Sec {
		key: string;
		title: string;
		total: number;
		items: GoalPlan[];
	}
	/** a person's expenses in folds: by the month they are due, or by the group of their category */
	function sections(personId: number): Sec[] {
		const list = goalsOf(personId).filter((g) => only === null || (g.tags ?? []).includes(only));
		const byDue = (a: GoalPlan, b: GoalPlan) => a.due.localeCompare(b.due) || a.goal.sortOrder - b.goal.sortOrder;
		if (mode === 'group') return byGroup(list, cats).map((g) => ({ key: `${personId}:g:${g.key}`, title: g.name || t('plan.nogroup'), total: g.total, items: g.items.map((x) => planOf(x, now)).sort(byDue) }));
		const out = new Map<string, Sec>();
		for (const x of list.filter(dated).map((g) => planOf(g, now)).sort(byDue)) {
			const sec = out.get(x.due) ?? { key: `${personId}:m:${x.due}`, title: monthName(x.due), total: 0, items: [] };
			sec.items.push(x);
			sec.total += x.goal.amount;
			out.set(x.due, sec);
		}
		return [...out.values()];
	}
	function fold(key: string) {
		closed = closed.includes(key) ? closed.filter((k) => k !== key) : [...closed, key];
		folds.write(closed);
	}
	function foldAll() {
		closed = allKeys.every((k) => closed.includes(k)) ? closed.filter((k) => !allKeys.includes(k)) : [...new Set([...closed, ...allKeys])];
		folds.write(closed);
	}
	let problem = $state<string | null>(null);
	const now = ui.now;
	type Form = { id: number | null; personId: number; name: string; kind: 'yearly' | 'once' | 'someday'; mm: string; yyyy: string; amountExpr: string; savedExpr: string; note: string; categoryId: number | ''; tags: string };
	let form = $state<Form | null>(null);
	let formError = $state<string | null>(null);

	const person = (id: number) => data?.people.find((p) => p.id === id);
	const tint = (p: Person | undefined) => (p ? colorOf(p.color)[ui.dark ? 'dark' : 'light'] : 'var(--muted)');
	const shownPeople = $derived((data?.people ?? []).filter((p) => ui.view === 'all' || p.id === ui.view));
	/**
	 * The year as twelve tiles (owner 3.12.2026: «экран перегружен… иконки 12-ти месяцев, нажатие на месяц покажет
	 * расходы; смогу перепрыгивать через месяцы»): each month with its sum and count, what is overdue in the first
	 * one, what is further than a year — in a tile of its own.
	 */
	const year = $derived.by(() => {
		const list = (data?.goals ?? []).filter((g) => dated(g) && shownPeople.some((p) => p.id === g.personId) && (only === null || (g.tags ?? []).includes(only))).map((g) => planOf(g, now));
		const months = Array.from({ length: 12 }, (_, i) => addMonths(now, i));
		const sum = (xs: GoalPlan[]) => xs.reduce((n, x) => n + x.goal.amount, 0);
		const tiles = months.map((m) => {
			const items = list.filter((x) => (x.due < now ? now : x.due) === m);
			return { month: m, items, total: sum(items) };
		});
		const later = list.filter((x) => x.due > months[11]);
		return { tiles: [...tiles, ...(later.length ? [{ month: 'later', items: later, total: sum(later) }] : [])] };
	});
	/**
	 * The year's load (owner 3.12.2026: «календарь… графическая нагрузка на месяц: тяжёлый — высокий бар почти
	 * красным, лёгкий — низкий зелёным; с бенчмарком и без»). A bar in every month's tile: its height — the month's
	 * sum, its colour — how heavy the month is. Against a benchmark the bar stands on the ordinary month (grey) and
	 * is coloured by what the future expenses add to it; without one — against the year's heaviest month.
	 */
	let templates = $state<Template[]>([]);
	let bench = $state('');
	let benchData = $state<{ categories: Category[]; cells: Cell[] } | null>(null);
	async function loadBench(key: string) {
		bench = key;
		try {
			localStorage.setItem('finances-load-bench', key);
		} catch {
			/* ignore */
		}
		if (!key) return (benchData = null);
		try {
			const f = await api(`/api/frame?m=${key}`);
			benchData = { categories: f.categories, cells: f.cells };
		} catch {
			benchData = null;
		}
	}
	const load = $derived.by(() => {
		const ids = shownPeople.map((p) => p.id);
		const rows = year.tiles.filter((x) => x.month !== 'later').map((x) => ({ month: x.month, extra: x.total, base: benchData ? templateLoad(benchData.categories, benchData.cells, x.month, ids) : 0 }));
		const maxExtra = Math.max(0, ...rows.map((r) => r.extra));
		const maxTotal = Math.max(1, ...rows.map((r) => r.base + r.extra));
		return new Map(rows.map((r) => [r.month, { ...r, level: loadLevel(r.extra, r.base, maxExtra), baseH: (r.base / maxTotal) * 100, extraH: (r.extra / maxTotal) * 100 }]));
	});
	const chosen = $derived(year.tiles.find((x) => x.month === picked) ?? year.tiles.find((x) => x.items.length) ?? year.tiles[0]);
	const mShort = (m: string) => (m === 'later' ? t('future.later') : new Intl.DateTimeFormat(i18n.locale, { month: 'short', timeZone: 'UTC' }).format(new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5)) - 1, 1))));
	const allKeys = $derived(shownPeople.flatMap((p) => sections(p.id).map((x) => x.key)));
	const goalsOf = (id: number) => (data?.goals ?? []).filter((g) => g.personId === id);
	const family = $derived(goalsTotal(data?.goals ?? [], now));
	const MONTHS = Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, '0'));
	const YEARS = Array.from({ length: 12 }, (_, i) => String(Number(now.slice(0, 4)) + i));
	const mName = (mm: string) => new Intl.DateTimeFormat(i18n.locale, { month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2024, Number(mm) - 1, 1)));

	async function act(body?: Record<string, unknown>) {
		try {
			data = await api('/api/goals', body);
			problem = null;
			return true;
		} catch (e) {
			(form ? (formError = (e as Error).message) : (problem = (e as Error).message));
			return false;
		}
	}
	onMount(() => {
		closed = folds.read();
		try {
			const m = localStorage.getItem('finances-future-mode');
			if (m === 'all' || m === 'group' || m === 'month' || m === 'tiles') mode = m;
		} catch {
			/* ignore */
		}
		act();
		// the benchmarks the year can be weighed against, and the one chosen last time
		api(`/api/frame?m=${now}`)
			.then((f) => {
				templates = f.templates ?? [];
				let k: string | null = null;
				try {
					k = localStorage.getItem('finances-load-bench');
				} catch {
					/* ignore */
				}
				if (k && templates.some((x) => x.key === k)) loadBench(k);
			})
			.catch(() => {});
	});

	function edit(g: Goal | null, personId?: number, kind: Form['kind'] = 'yearly') {
		formError = null;
		form = g
			? { id: g.id, personId: g.personId, name: g.name, kind: g.kind, mm: g.kind === 'yearly' ? g.due : g.kind === 'once' ? g.due.slice(5) : now.slice(5), yyyy: g.kind === 'once' ? g.due.slice(0, 4) : now.slice(0, 4), amountExpr: g.amountExpr ?? String(g.amount / 100), savedExpr: g.savedExpr ?? (g.saved ? String(g.saved / 100) : ''), note: g.note ?? '', categoryId: g.categoryId ?? '', tags: (g.tags ?? []).map(tagName).join(' ') }
			: { id: null, personId: personId ?? data!.people[0].id, name: '', kind, mm: now.slice(5), yyyy: now.slice(0, 4), amountExpr: '', savedExpr: '', note: '', categoryId: '', tags: '' };
	}
	async function save() {
		if (!form) return;
		const f = form;
		const body = { action: 'save', ...(f.id ? { id: f.id } : {}), personId: f.personId, name: f.name, kind: f.kind, due: f.kind === 'yearly' ? f.mm : f.kind === 'once' ? `${f.yyyy}-${f.mm}` : '', amountExpr: f.amountExpr, savedExpr: f.savedExpr, note: f.note, categoryId: f.categoryId === '' ? null : f.categoryId, tags: f.tags.split(/[\s,]+/).map((x) => x.replace(/^#/, '')).filter(Boolean) };
		if (await act(body)) form = null;
	}
	/**
	 * The whole picture in one list (owner 5.12.2026: «будущие расходы — не только по месяцам и группам, но списком
	 * приоритетов: важнее сверху. „Хочу, но не знаю когда“ я организую перетаскиванием. Список с датами и список без
	 * дат обязаны быть в одном списке, чтобы показывать всю картину: сначала месяцы, каждый свёрнут в одну строчку с
	 * суммой; далее — без месяцев, его я и организую по срочности; могу перетащить в нужный месяц или „⋯“ — в месяц»).
	 */
	const wishes = $derived((data?.goals ?? []).filter((g) => !dated(g) && shownPeople.some((p) => p.id === g.personId) && (only === null || (g.tags ?? []).includes(only))).sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id));
	const wishSum = $derived(wishes.reduce((n, g) => n + g.amount, 0));
	/** the deals in parts: their payments still to come in a month, for the people shown */
	const instOf = (m: string) => (data?.installments ?? []).filter((x) => x.month === m && shownPeople.some((p) => p.id === x.personId));
	const instSum = (xs: Installment[]) => xs.reduce((n, x) => n + x.amount, 0);
	const instYear = $derived(year.tiles.filter((x) => x.month !== 'later').reduce((n, x) => n + instSum(instOf(x.month)), 0));
	const yearSum = $derived(year.tiles.filter((x) => x.month !== 'later').reduce((n, x) => n + x.total, 0));
	let openMonths = $state<string[]>([]);
	const toggleMonth = (m: string) => (openMonths = openMonths.includes(m) ? openMonths.filter((x) => x !== m) : [...openMonths, m]);
	/** the expense whose «⋯» is open: the months to put it into, and what else can be done with it */
	let menuFor = $state<number | null>(null);
	async function toMonth(id: number, month: string) {
		if (await act({ action: 'save', id, kind: 'once', due: month })) ((menuFor = null), openMonths.includes(month) || (openMonths = [...openMonths, month]));
	}
	// the same grip as the categories' rows have: a wish is dragged among the wishes, or onto a month's line
	let drag = $state<{ id: number; lastY: number; over: string | null; moved: boolean } | null>(null);
	function grab(e: PointerEvent, id: number) {
		e.preventDefault();
		menuFor = null;
		drag = { id, lastY: e.clientY, over: null, moved: false };
		document.body.style.userSelect = 'none';
		window.addEventListener('pointermove', dragMove);
		window.addEventListener('pointerup', dragEnd);
		window.addEventListener('pointercancel', dragEnd);
	}
	function dragMove(e: PointerEvent) {
		if (!drag || !data) return;
		const down = e.clientY > drag.lastY;
		drag.lastY = e.clientY;
		if (e.clientY < 90) window.scrollBy(0, -14);
		else if (e.clientY > window.innerHeight - 90) window.scrollBy(0, 14);
		const el = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
		const monthEl = el?.closest<HTMLElement>('[data-month]');
		drag.over = monthEl?.dataset.month ?? null;
		const rowEl = el?.closest<HTMLElement>('[data-wish]');
		const target = rowEl ? Number(rowEl.dataset.wish) : null;
		if (drag.over || !rowEl || !target || target === drag.id) return;
		const r = rowEl.getBoundingClientRect();
		if (down ? e.clientY < r.top + r.height / 2 : e.clientY > r.top + r.height / 2) return;
		const ids = wishes.map((g) => g.id).filter((id) => id !== drag!.id);
		ids.splice(ids.indexOf(target) + (down ? 1 : 0), 0, drag.id);
		const places = wishes.map((g) => g.sortOrder).sort((a, b) => a - b);
		for (let i = 1; i < places.length; i++) if (places[i] <= places[i - 1]) places[i] = places[i - 1] + 0.001;
		const at = new Map(ids.map((id, i) => [id, places[i]]));
		data.goals = data.goals.map((g) => (at.has(g.id) ? { ...g, sortOrder: at.get(g.id)! } : g));
		drag.moved = true;
	}
	async function dragEnd() {
		window.removeEventListener('pointermove', dragMove);
		window.removeEventListener('pointerup', dragEnd);
		window.removeEventListener('pointercancel', dragEnd);
		document.body.style.userSelect = '';
		const d = drag;
		drag = null;
		if (!d) return;
		if (d.over) return void (await toMonth(d.id, d.over));
		if (d.moved) await act({ action: 'order', ids: wishes.map((g) => g.id) });
	}
	async function finish(action: 'pay' | 'delete') {
		if (form?.id && (await act({ action, id: form.id, now }))) form = null;
	}
	const when = (p: GoalPlan) => (p.goal.kind === 'someday' ? t('future.nodate') : p.monthsLeft < 0 ? t('future.overdue') : p.monthsLeft === 0 ? t('future.dueNow') : `${t('future.left')} ${p.monthsLeft}`);
</script>

{#snippet totals(x: GoalsTotal)}
	<dl class="sum">
		<div><dt>{t('future.now')}</dt><dd class="num big">{fmt(x.now, i18n.locale)}</dd></div>
		<div><dt>{t('future.saved')}</dt><dd class="num">{fmt(x.saved, i18n.locale)}</dd></div>
		<div><dt>{t('future.year')}</dt><dd class="num">{fmt(x.year, i18n.locale)} <small>· {fmt(x.average, i18n.locale)} {t('future.average')}</small></dd></div>
	</dl>
{/snippet}

{#snippet item(p: GoalPlan)}
	{@const g = p.goal}
	{@const pct = g.amount ? Math.min(100, Math.round((g.saved / g.amount) * 100)) : 0}
	<li>
		<button class="goal" onclick={() => edit(g)}>
			<span class="gtop">
				<span class="gname">{#if (mode === 'tiles' || mode === 'all') && ui.view === 'all'}<span class="dot" style:--c={tint(person(g.personId))}></span>{/if}{#if g.kind === 'yearly'}<Repeat size={13} />{/if}{g.name}</span>
				<Comment text={g.note} readonly><b class="num gsum">{fmt(g.amount, i18n.locale)}</b></Comment>
			</span>
			<span class="bar" aria-hidden="true"><i style:width="{pct}%"></i></span>
			{#if g.categoryId || g.tags?.length || mode === 'group'}
				<span class="gmeta">{#if mode === 'group'}<span>{p.due ? monthName(p.due) : t('future.nodate')}</span>{/if}{#if g.categoryId}<span>{pathOf(g.categoryId, cats)}</span>{/if}{#each g.tags ?? [] as tg (tg)}<span class="tag">#{tagName(tg)}</span>{/each}</span>
			{/if}
			<span class="gsub">
				<span>{#if p.need === 0}{t('future.ready')} ✓{:else}{t('future.ready')} <span class="num">{fmt(g.saved, i18n.locale)}</span> {t('future.of')} <span class="num">{fmt(g.amount, i18n.locale)}</span>{/if}</span>
				<span class:late={p.monthsLeft < 0}>{when(p)}{#if p.monthly}{' · '}<span class="num">{fmt(p.monthly, i18n.locale)}</span> {t('future.perMonth')}{/if}</span>
			</span>
		</button>
	</li>
{/snippet}

{#snippet block(p: Person)}
	{@const list = goalsOf(p.id)}
	{@const tot = goalsTotal(list, now)}
	<section class="person" style:--c={tint(p)} aria-label={p.name} use:foldable={`fut:p${p.id}`}>
		<header>
			<h2><span class="dot"></span>{p.name} <HelpIcon topic="future.monthly" /></h2>
			<button class="pill" onclick={() => edit(null, p.id)}><Plus size={16} /> {t('future.add')}</button>
		</header>
		{#if !list.length}
			<p class="note">{t('future.empty')}</p>
		{:else}
			{@render totals(tot)}
			<div class="crow">
				{#if tot.savedThisMonth}
					<p class="ok"><Check size={16} /> {t('future.contributed')}</p>
				{:else if tot.now}
					<button class="primary" onclick={() => act({ action: 'contribute', now, personId: p.id })}>{t('future.contribute')} {monthName(now)} · <span class="num">{fmt(tot.now, i18n.locale)}</span></button>
				{/if}
				<HelpIcon topic="future.contribute" />
			</div>
			{#each sections(p.id) as sec (sec.key)}
				{@const shut = closed.includes(sec.key)}
				<div class="month" class:shut>
					<button class="fhead" aria-expanded={!shut} onclick={() => fold(sec.key)}>
						<span class="chev"><ChevronDown size={16} /></span>
						<span class="ftitle">{sec.title} <small>{sec.items.length}</small></span>
						<b><Money value={sec.total} cents="auto" /></b>
					</button>
					{#if !shut}<ul>{#each sec.items as x (x.goal.id)}{@render item(x)}{/each}</ul>{/if}
				</div>
			{/each}
		{/if}
	</section>
{/snippet}

<div class="head">
	<h1>{t('future.title')} <HelpIcon topic="future.screen" /></h1>
	<p class="remind">{t('future.remind')}</p>
</div>

{#if problem}<p class="error" role="alert">{problem}</p>{/if}

{#if data}
	<ViewSwitch people={data.people} />
	{#if ui.view === 'all' && family.count}
		<section class="card" use:foldable={'fut:family'}>
			<h2>{t('future.family')}</h2>
			{@render totals(family)}
		</section>
	{/if}
	{#if data.deals?.length}
		<DealsList deals={data.deals.filter((d) => ui.view === 'all' || d.personId === ui.view)} now={ui.now} categories={data.categories} people={data.people.map((p) => ({ id: p.id, name: p.name, tint: tint(p) }))} onClose={(ids) => act({ action: 'dealClose', ids })} />
	{/if}
	{#if data.goals.length}
		<div class="tools">
			<div class="seg small" role="radiogroup" aria-label={t('future.groupBy')}>
				<button role="radio" aria-checked={mode === 'all'} class:on={mode === 'all'} onclick={() => setMode('all')}>{t('future.byAll')}</button>
				<button role="radio" aria-checked={mode === 'tiles'} class:on={mode === 'tiles'} onclick={() => setMode('tiles')}>{t('future.byTiles')}</button>
				<button role="radio" aria-checked={mode === 'month'} class:on={mode === 'month'} onclick={() => setMode('month')}>{t('future.byMonth')}</button>
				<button role="radio" aria-checked={mode === 'group'} class:on={mode === 'group'} onclick={() => setMode('group')}>{t('future.byGroup')}</button>
			</div>
			<HelpIcon topic="future.groups" size={16} />
			{#if mode !== 'tiles' && mode !== 'all'}<button class="foldall" onclick={foldAll}>{allKeys.every((k) => closed.includes(k)) ? t('fold.open') : t('fold.close')}</button>{/if}
		</div>
		{#if data.tags.some((x) => sums.has(x.id))}
			<div class="filters">
				{#each data.tags.filter((x) => sums.has(x.id)) as tg (tg.id)}
					<button class:on={only === tg.id} onclick={() => (only = only === tg.id ? null : tg.id)}>#{tg.name} <Money value={sums.get(tg.id) ?? 0} cents="none" /></button>
				{/each}
			</div>
		{/if}
	{/if}
	{#if mode === 'all'}
		<!-- the whole picture: the months first, a line each; then what has no date, in the order of its importance -->
		<section class="card picture">
			<header>
				<h2>{t('future.all')} <HelpIcon topic="future.someday" /></h2>
				<button class="pill" onclick={() => edit(null, shownPeople[0]?.id)}><Plus size={16} /> {t('future.add')}</button>
			</header>
			<ul class="mrows">
				{#each year.tiles as m (m.month)}
					{@const open = openMonths.includes(m.month)}
					{@const inst = m.month === 'later' ? [] : instOf(m.month)}
					<li data-month={m.month === 'later' ? undefined : m.month} class:over={drag?.over === m.month} class:blank={!m.items.length && !inst.length}>
						<button class="mrow" aria-expanded={open} disabled={!m.items.length && !inst.length} onclick={() => toggleMonth(m.month)}>
							<span class="chev" class:open><ChevronDown size={16} /></span>
							<span class="mname">{m.month === 'later' ? t('future.later') : monthName(m.month)}{#if inst.length}<span class="inst"><CalendarClock size={12} />{t('inst.month')} <span class="num">{fmt(Math.round(instSum(inst) / 100) * 100, i18n.locale)}</span></span>{/if}</span>
							{#if m.items.length}<small>{m.items.length}</small>{:else}<small></small>{/if}
							<b class="num">{#if m.items.length}{fmt(m.total, i18n.locale)}{:else}—{/if}</b>
						</button>
						{#if open && (m.items.length || inst.length)}
							<ul class="in">
								{#each m.items as x (x.goal.id)}{@render item(x)}{/each}
								<!-- what the deals in parts take that month: bound already, nothing to save for -->
								{#each inst as x (x.id)}<li class="instl"><CalendarClock size={14} /><span>{x.merchant} <small>{x.n}/{x.of} · {pathOf(x.categoryId, cats)}</small></span><b class="num">{fmt(x.amount, i18n.locale)}</b></li>{/each}
							</ul>
						{/if}
					</li>
				{/each}
			</ul>
			<p class="mtotal"><span>{t('future.year')}</span> <b class="num">{fmt(yearSum, i18n.locale)}</b> <small>· <span class="num">{fmt(Math.round(yearSum / 12 / 100) * 100, i18n.locale)}</span> {t('future.average')}</small></p>
			{#if instYear}<p class="mtotal inst-total"><CalendarClock size={14} /><span>{t('inst.ahead')}</span> <b class="num">{fmt(instYear, i18n.locale)}</b></p>{/if}

			<header class="wh">
				<h3>{t('future.someday')}{#if wishes.length} <small>{wishes.length}</small>{/if}</h3>
				{#if wishes.length}<b class="num">{fmt(wishSum, i18n.locale)}</b>{/if}
				<button class="pill" onclick={() => edit(null, shownPeople[0]?.id, 'someday')}><Plus size={16} /> {t('future.add')}</button>
			</header>
			<p class="note">{wishes.length ? t('future.someday.note') : t('future.someday.empty')}</p>
			<ol class="wishes">
				{#each wishes as g, i (g.id)}
					<li data-wish={g.id} class:dragging={drag?.id === g.id}>
						<div class="wrow">
							<span class="grip" role="button" tabindex="-1" aria-label="{t('plan.drag')}: {g.name}" title={t('plan.drag')} onpointerdown={(e) => grab(e, g.id)}><GripVertical size={16} /></span>
							<button class="wmain" onclick={() => edit(g)}>
								<span class="rank">{i + 1}</span>
								<span class="wname">{#if ui.view === 'all'}<span class="dot" style:--c={tint(person(g.personId))}></span>{/if}{g.name}</span>
								<b class="num">{fmt(g.amount, i18n.locale)}</b>
							</button>
							<button class="dots" aria-label="{t('future.more')}: {g.name}" title={t('future.more')} aria-expanded={menuFor === g.id} onclick={() => (menuFor = menuFor === g.id ? null : g.id)}><Ellipsis size={18} /></button>
						</div>
						{#if menuFor === g.id}
							<div class="wmenu">
								<span class="cap">{t('future.toMonth')}</span>
								<div class="mchips">
									{#each year.tiles.filter((x) => x.month !== 'later') as m (m.month)}
										<button onclick={() => toMonth(g.id, m.month)}>{mShort(m.month)}{#if m.month.slice(5) === '01'} <small>{m.month.slice(0, 4)}</small>{/if}</button>
									{/each}
								</div>
								<div class="wacts">
									<button aria-label={t('diary.toDiary')} title={t('diary.toDiary')} onclick={() => ((menuFor = null), openDiary({ kind: 'decide', subject: `goal:${g.id}`, label: g.name, personId: g.personId }))}><NotebookPen size={16} /></button>
									<button aria-label={t('goal.edit')} title={t('goal.edit')} onclick={() => ((menuFor = null), edit(g))}><Pencil size={16} /></button>
									<button aria-label={t('goal.pay')} title={t('goal.pay')} onclick={() => act({ action: 'pay', id: g.id, now }).then(() => (menuFor = null))}><Check size={16} /></button>
									<button class="danger" aria-label={t('goal.delete')} title={t('goal.delete')} onclick={() => act({ action: 'delete', id: g.id }).then(() => (menuFor = null))}><Trash2 size={16} /></button>
								</div>
							</div>
						{/if}
					</li>
				{/each}
			</ol>
		</section>
	{:else if mode === 'tiles' && data.goals.length}
		{#if templates.length}
			<label class="benchsel">
				<span>{t('load.against')}</span>
				<select value={bench} onchange={(e) => loadBench(e.currentTarget.value)}>
					<option value="">{t('load.none')}</option>
					{#each templates as x (x.key)}<option value={x.key}>{x.name}</option>{/each}
				</select>
			</label>
		{/if}
		<div class="year">
			{#each year.tiles as m (m.month)}
				{@const l = load.get(m.month)}
				<button class="tile" class:on={chosen?.month === m.month} class:blank={!m.items.length && !l?.base} aria-pressed={chosen?.month === m.month} onclick={() => (picked = m.month)}>
					<span class="tm">{mShort(m.month)}{#if m.month !== 'later' && m.month.slice(5) === '01'} <small>{m.month.slice(0, 4)}</small>{/if}</span>
					<span class="lbar" aria-hidden="true">
						{#if l?.base}<i class="base" style:height="{Math.max(3, l.baseH)}%"></i>{/if}
						{#if l?.extra}<i class="extra" style:height="{Math.max(4, l.extraH)}%" style:background={loadColor(l.level, ui.dark)}></i>{/if}
					</span>
					{#if m.items.length}<b><Money value={m.total} cents="none" /></b>{:else}<b class="none">—</b>{/if}
					{#if l?.base}<small>{t('load.total')} <Money value={l.base + l.extra} cents="none" /></small>{:else if m.items.length}<small>{m.items.length}</small>{/if}
				</button>
			{/each}
		</div>
		<p class="legend">
			<span>{t('load.light')}</span>
			<i class="grad" style:background="linear-gradient(to {i18n.lang === 'he' ? 'left' : 'right'}, {[0, 0.25, 0.5, 0.75, 1].map((x) => loadColor(x, ui.dark)).join(', ')})"></i>
			<span>{t('load.heavy')}</span>
			{#if benchData}<i class="sw"></i><span>{t('load.base')}</span>{/if}
			<HelpIcon topic="future.load" size={15} />
		</p>
		{#if chosen}
			<section class="card chosen">
				<header>
					<h2>{chosen.month === 'later' ? t('future.later') : monthName(chosen.month)}</h2>
					{#if chosen.items.length}<b><Money value={chosen.total} cents="auto" /></b>{/if}
					<button class="pill" onclick={() => edit(null, shownPeople[0]?.id)}><Plus size={16} /> {t('future.add')}</button>
				</header>
				{#if chosen.items.length}<ul>{#each chosen.items as x (x.goal.id)}{@render item(x)}{/each}</ul>{:else}<p class="note">{t('future.noneHere')}</p>{/if}
			</section>
		{/if}
	{:else}
	<div class="blocks" class:two={shownPeople.length > 1}>
		{#each shownPeople as p (p.id)}{@render block(p)}{/each}
	</div>
	{/if}
{/if}

{#if form}
	{@const f = form}
	<div class="backdrop" role="presentation" onclick={() => (form = null)}></div>
	<div class="sheet" role="dialog" aria-label={f.id ? f.name : t('goal.new')}>
		<header><b>{f.id ? f.name : t('goal.new')}</b><button class="link" onclick={() => (form = null)}>{t('cancel')}</button></header>
		<div class="fields">
			<label>{t('goal.name')}<input bind:value={f.name} maxlength="120" /></label>
			<label>{t('goal.amount')}<input class="num" bind:value={f.amountExpr} inputmode="text" autocomplete="off" placeholder="2600" /></label>
			<div class="seg" role="radiogroup">
				<button role="radio" aria-checked={f.kind === 'yearly'} class:on={f.kind === 'yearly'} onclick={() => (f.kind = 'yearly')}>{t('goal.yearly')}</button>
				<button role="radio" aria-checked={f.kind === 'once'} class:on={f.kind === 'once'} onclick={() => (f.kind = 'once')}>{t('goal.once')}</button>
				<button role="radio" aria-checked={f.kind === 'someday'} class:on={f.kind === 'someday'} onclick={() => (f.kind = 'someday')}>{t('goal.someday')}</button>
			</div>
			{#if f.kind === 'someday'}<p class="note">{t('goal.someday.note')}</p>{/if}
			<div class="pair" hidden={f.kind === 'someday'}>
				<label>{t('goal.month')}<select bind:value={f.mm}>{#each MONTHS as m (m)}<option value={m}>{mName(m)}</option>{/each}</select></label>
				{#if f.kind === 'once'}<label>{t('goal.year')}<select bind:value={f.yyyy}>{#each YEARS as y (y)}<option value={y}>{y}</option>{/each}</select></label>{/if}
			</div>
			<p class="lbl">{t('goal.who')}</p>
			<div class="seg" role="radiogroup">
				{#each data?.people ?? [] as p (p.id)}<button role="radio" aria-checked={f.personId === p.id} class:on={f.personId === p.id} onclick={() => (f.personId = p.id)}>{p.name}</button>{/each}
			</div>
			<label>{t('goal.saved')}<input class="num" bind:value={f.savedExpr} inputmode="text" autocomplete="off" placeholder="0" /></label>
			<label>{t('plan.group')}
				<select bind:value={f.categoryId}>
					<option value="">{t('plan.nogroup')}</option>
					{#each cats.filter((c) => c.parentId === null) as g (g.id)}
						<option value={g.id}>{g.name}</option>
						{#each cats.filter((c) => c.parentId === g.id) as c (c.id)}<option value={c.id}>&nbsp;&nbsp;&nbsp;{c.name}</option>{/each}
					{/each}
				</select>
			</label>
			<label>{t('plan.tagsLabel')}<input bind:value={f.tags} list="goaltags" placeholder={t('plan.tagAdd')} autocomplete="off" /></label>
			<datalist id="goaltags">{#each data?.tags ?? [] as tg (tg.id)}<option value={tg.name}></option>{/each}</datalist>
			<label>{t('goal.note')}<input bind:value={f.note} maxlength="1000" /></label>
		</div>
		{#if formError}<p class="error" role="alert">{formError}</p>{/if}
		<button class="primary" disabled={!f.name.trim() || !f.amountExpr.trim()} onclick={save}>{t('save')}</button>
		{#if f.id}
			<div class="pair">
				<button class="quiet" onclick={() => finish('pay')}><Check size={16} /> {t('goal.pay')}</button>
				<button class="quiet danger" onclick={() => finish('delete')}>{t('goal.delete')}</button>
			</div>
			<p class="note">{t(f.kind === 'yearly' ? 'goal.pay.hint.yearly' : 'goal.pay.hint.once')}</p>
		{/if}
	</div>
{/if}

<style>
	/* nothing here is stretched over the whole screen: a list reads in a column */
	.blocks:not(.two),
	.year,
	.chosen,
	.tools,
	.filters {
		max-width: 620px;
	}
	.card {
		max-width: 620px;
		box-sizing: border-box;
	}
	.year {
		display: grid;
		grid-template-columns: repeat(4, minmax(0, 1fr));
		gap: 6px;
		margin-bottom: 12px;
	}
	.tile {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 1px;
		min-height: 120px;
		padding: 8px 10px;
		border: 1px solid transparent;
		border-radius: 12px;
		background: var(--surface);
		text-align: start;
		cursor: pointer;
	}
	/* the month's load: a bar that stands on the tile's floor — the ordinary month in grey, what is added in colour */
	.lbar {
		display: flex;
		flex-direction: column-reverse;
		gap: 2px;
		width: 100%;
		height: 52px;
		margin: 4px 0 3px;
	}
	.lbar i {
		display: block;
		flex: none;
		width: 100%;
	}
	.lbar .base {
		border-radius: 2px;
		background: var(--surface-2);
	}
	.lbar .extra {
		border-radius: 4px 4px 2px 2px;
	}
	.lbar .base + .extra {
		border-radius: 4px 4px 0 0;
	}
	.benchsel {
		display: flex;
		align-items: center;
		gap: 8px;
		max-width: 620px;
		margin-bottom: 8px;
		font-size: 13px;
		color: var(--muted);
	}
	.benchsel select {
		min-height: 36px;
		padding: 0 10px;
		border: 1px solid var(--line);
		border-radius: 10px;
		background: var(--surface);
		color: var(--text);
		font-size: 14px;
	}
	.legend {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px;
		max-width: 620px;
		margin: 8px 0 12px;
		font-size: 12px;
		color: var(--muted);
	}
	.legend .grad {
		width: 72px;
		height: 8px;
		border-radius: 4px;
	}
	.legend .sw {
		width: 12px;
		height: 8px;
		margin-inline-start: 10px;
		border-radius: 2px;
		background: var(--surface-2);
		box-shadow: inset 0 0 0 1px var(--line);
	}
	.tile.on {
		border-color: var(--text);
		box-shadow: inset 0 0 0 1px var(--text);
	}
	.tile.blank {
		background: none;
		border-color: var(--line);
		color: var(--muted);
	}
	.tm {
		font-size: 12px;
		font-weight: 600;
		text-transform: capitalize;
		color: var(--muted);
	}
	.tile b {
		font-size: 15px;
		direction: ltr;
	}
	.tile b.none {
		font-weight: 400;
	}
	.tile small {
		font-size: 11px;
		color: var(--muted);
	}
	.chosen > header {
		display: flex;
		align-items: center;
		gap: 10px;
		margin-bottom: 6px;
	}
	.chosen h2 {
		flex: 1;
		margin: 0;
		font-size: 17px;
	}
	.chosen ul {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.gname .dot {
		flex: none;
		width: 9px;
		height: 9px;
		border-radius: 50%;
		background: var(--c);
	}
	.gsum {
		display: block;
		padding-inline-end: 12px;
	}
	.tools {
		display: flex;
		align-items: center;
		gap: 8px;
		margin: 0 2px 10px;
	}
	.tools .seg {
		flex: 1;
		max-width: 320px;
	}
	.foldall {
		margin-inline-start: auto;
		min-height: 32px;
		padding: 0 4px;
		border: none;
		background: none;
		color: var(--muted);
		font-size: 13px;
		text-decoration: underline;
		cursor: pointer;
	}
	.filters {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		margin: 0 2px 10px;
	}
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
	.filters button.on {
		border-color: var(--text);
		background: var(--text);
		color: var(--bg);
		font-weight: 600;
	}
	.fhead {
		display: grid;
		grid-template-columns: 18px minmax(0, 1fr) auto;
		align-items: center;
		gap: 6px;
		width: 100%;
		min-height: 40px;
		padding: 0;
		border: none;
		border-top: 1px solid var(--line);
		background: none;
		text-align: start;
		cursor: pointer;
	}
	.fhead b {
		direction: ltr;
	}
	.ftitle {
		font-weight: 700;
	}
	.ftitle small {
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
	.gmeta {
		display: flex;
		flex-wrap: wrap;
		gap: 4px 10px;
		font-size: 12px;
		color: var(--muted);
	}
	.tag {
		padding: 0 7px;
		border-radius: 999px;
		background: var(--surface-2);
		color: var(--text);
	}
	.head {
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
		display: flex;
		align-items: center;
		gap: 8px;
		margin: 0;
		font-size: 18px;
	}
	.blocks {
		display: grid;
		gap: 12px;
	}
	@media (min-width: 900px) {
		.blocks.two {
			grid-template-columns: 1fr 1fr;
			align-items: start;
		}
	}
	.person {
		border-inline-start: 4px solid var(--c);
	}
	.person > header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
	}
	.dot {
		flex: none;
		width: 10px;
		height: 10px;
		border-radius: 50%;
		background: var(--c);
	}
	.pill {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		min-height: 34px;
		padding: 0 12px;
		border: 1px solid var(--line);
		border-radius: 999px;
		background: none;
		font-size: 14px;
		cursor: pointer;
	}
	.sum {
		display: flex;
		flex-wrap: wrap;
		gap: 6px 20px;
		margin: 10px 0;
	}
	.sum div {
		display: flex;
		flex-direction: column;
	}
	.sum dt {
		font-size: 12px;
		color: var(--muted);
	}
	.sum dd {
		margin: 0;
		font-weight: 700;
	}
	.sum .big {
		font-size: 22px;
		font-weight: 800;
	}
	.sum small {
		font-weight: 400;
		color: var(--muted);
	}
	.primary {
		width: 100%;
		min-height: 46px;
		border: none;
		border-radius: var(--r);
		background: var(--accent);
		color: var(--accent-text);
		font-weight: 700;
		cursor: pointer;
	}
	.primary:disabled {
		opacity: 0.5;
	}
	.crow {
		display: flex;
		align-items: center;
		gap: 6px;
	}
	.crow .primary,
	.crow .ok {
		flex: 1;
	}
	.ok {
		display: flex;
		align-items: center;
		gap: 6px;
		margin: 0;
		font-weight: 600;
		color: var(--up);
	}
	.note {
		margin: 8px 0 0;
		font-size: 13px;
		color: var(--muted);
	}
	.month {
		margin-top: 12px;
		padding-top: 8px;
		border-top: 1px solid var(--line);
	}
	ul {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.goal {
		width: 100%;
		display: flex;
		flex-direction: column;
		gap: 4px;
		padding: 8px;
		border: none;
		border-radius: 10px;
		background: none;
		text-align: start;
		cursor: pointer;
	}
	.goal:hover {
		background: var(--surface-2);
	}
	.gtop,
	.gsub {
		display: flex;
		justify-content: space-between;
		gap: 8px;
	}
	.gname {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-width: 0;
		font-weight: 600;
	}
	.gsub {
		flex-wrap: wrap;
		font-size: 12px;
		color: var(--muted);
	}
	.late {
		color: var(--down);
		font-weight: 600;
	}
	/* how much of the sum is already there */
	.bar {
		height: 6px;
		border-radius: 3px;
		background: var(--surface-2);
		overflow: hidden;
	}
	.bar i {
		display: block;
		height: 100%;
		border-radius: 3px;
		background: var(--c);
	}
	.error {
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
		max-height: 92vh;
		overflow-y: auto;
		margin: 0 auto;
		display: flex;
		flex-direction: column;
		gap: 10px;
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
		flex: 1;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 6px;
		min-height: 44px;
		border: 1px solid var(--line);
		border-radius: 10px;
	}
	.quiet.danger {
		color: var(--down);
	}
	.fields {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
	.fields label,
	.lbl {
		display: flex;
		flex-direction: column;
		gap: 4px;
		margin: 0;
		font-size: 13px;
		color: var(--muted);
	}
	.fields input,
	.fields select {
		box-sizing: border-box;
		width: 100%;
		min-height: 42px;
		padding: 0 10px;
		border: 1px solid var(--line);
		border-radius: 10px;
		background: var(--bg);
		color: var(--text);
		font-size: 16px;
	}
	.pair {
		display: flex;
		gap: 8px;
	}
	.pair > * {
		flex: 1;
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
		min-height: 38px;
		border: none;
		border-radius: 8px;
		background: none;
		cursor: pointer;
	}
	.seg button.on {
		background: var(--surface);
		font-weight: 700;
	}
	/* the whole picture: the months — a line each; then what has no date, by importance */
	.picture header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
	}
	.mrows,
	.wishes,
	.mrows .in {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.mrows {
		margin-top: 8px;
	}
	.mrows > li {
		border-top: 1px solid var(--line);
		border-radius: 8px;
	}
	/* a wish dragged over a month's line: it will stand in that month */
	.mrows > li.over {
		outline: 2px solid var(--accent);
		background: var(--surface-2, rgba(127, 127, 127, 0.12));
	}
	.mrow {
		display: grid;
		grid-template-columns: 18px minmax(0, 1fr) auto auto;
		align-items: center;
		gap: 8px;
		width: 100%;
		min-height: 38px;
		padding: 0 2px;
		border: none;
		background: none;
		color: inherit;
		font: inherit;
		text-align: start;
		cursor: pointer;
	}
	.mrow:disabled {
		cursor: default;
	}
	.mrows .blank .mrow {
		color: var(--muted);
	}
	.mrow small {
		color: var(--muted);
	}
	.mrow b {
		direction: ltr;
	}
	.chev {
		display: inline-flex;
		color: var(--muted);
		transform: rotate(-90deg);
		transition: transform 0.15s;
	}
	:global([dir='rtl']) .chev {
		transform: rotate(90deg);
	}
	.chev.open {
		transform: none;
	}
	.mrows .blank .chev {
		visibility: hidden;
	}
	.mrows .in {
		padding: 0 0 8px;
	}
	.mtotal {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 4px 8px;
		margin: 0;
		padding: 10px 2px 0;
		border-top: 2px solid var(--line);
		font-size: 14px;
	}
	.mtotal span:first-child,
	.mtotal small {
		color: var(--muted);
	}
	.mtotal b {
		direction: ltr;
	}
	.mtotal.inst-total {
		align-items: center;
		padding-top: 6px;
		border-top: none;
		color: var(--muted);
	}
	.mname .inst {
		display: inline-flex;
		align-items: center;
		gap: 3px;
		margin-inline-start: 8px;
		padding: 0 6px;
		border-radius: 999px;
		background: var(--surface-2);
		font-size: 11px;
		color: var(--muted);
		vertical-align: middle;
	}
	.instl {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 8px 0;
		border-top: 1px solid var(--line);
		color: var(--muted);
	}
	.instl span {
		flex: 1;
		min-width: 0;
		color: var(--text);
	}
	.instl small {
		color: var(--muted);
	}
	.picture .wh {
		margin-top: 20px;
	}
	.wh h3 {
		flex: 1;
		margin: 0;
		font-size: 16px;
	}
	.wh h3 small {
		margin-inline-start: 6px;
		font-weight: 400;
		color: var(--muted);
	}
	.wh b {
		direction: ltr;
	}
	.wishes {
		margin-top: 6px;
	}
	.wishes > li {
		border-top: 1px solid var(--line);
	}
	.wishes > li.dragging {
		background: var(--surface-2, rgba(127, 127, 127, 0.12));
		border-radius: 8px;
	}
	.wrow {
		display: flex;
		align-items: center;
		gap: 4px;
		min-height: 44px;
	}
	.grip {
		flex: none;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 26px;
		height: 40px;
		color: var(--muted);
		cursor: grab;
		touch-action: none;
	}
	.wmain {
		flex: 1;
		min-width: 0;
		display: flex;
		align-items: center;
		gap: 8px;
		min-height: 40px;
		padding: 0;
		border: none;
		background: none;
		color: inherit;
		font: inherit;
		text-align: start;
		cursor: pointer;
	}
	.rank {
		flex: none;
		min-width: 20px;
		color: var(--muted);
		font-size: 13px;
		font-variant-numeric: tabular-nums;
	}
	.wname {
		flex: 1;
		min-width: 0;
		display: inline-flex;
		align-items: center;
		gap: 6px;
		overflow-wrap: anywhere;
	}
	.wmain b {
		flex: none;
		direction: ltr;
	}
	.dots {
		flex: none;
		display: inline-grid;
		place-items: center;
		width: 36px;
		height: 36px;
		border: none;
		border-radius: 8px;
		background: none;
		color: var(--muted);
		cursor: pointer;
	}
	.wmenu {
		display: grid;
		gap: 8px;
		padding: 4px 0 12px;
		padding-inline-start: 30px;
	}
	.wmenu .cap {
		font-size: 13px;
		color: var(--muted);
	}
	.mchips {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
	}
	.mchips button,
	.wacts button {
		min-height: 34px;
		padding: 0 10px;
		border: 1px solid var(--line);
		border-radius: 999px;
		background: var(--surface);
		color: inherit;
		font-size: 14px;
		cursor: pointer;
	}
	.mchips small {
		color: var(--muted);
	}
	.wacts {
		display: flex;
		gap: 6px;
	}
	.wacts button {
		display: inline-grid;
		place-items: center;
		width: 40px;
		padding: 0;
		color: var(--muted);
	}
	.wacts .danger {
		color: var(--bad, #c0392b);
	}
</style>
