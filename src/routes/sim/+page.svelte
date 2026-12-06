<script lang="ts">
	import { onMount } from 'svelte';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
	import NotebookPen from '@lucide/svelte/icons/notebook-pen';
	import CalendarPlus from '@lucide/svelte/icons/calendar-plus';
	import HelpIcon from '#lib/help/HelpIcon.svelte';
	import Money from '#lib/Money.svelte';
	import MonthNav from '#lib/MonthNav.svelte';
	import Sheet from '#lib/Sheet.svelte';
	import ViewSwitch from '#lib/ViewSwitch.svelte';
	import { foldable } from '#lib/fold.js';
	import { openDiary } from '#lib/diary.svelte.js';
	import { addMonths, fmt } from '#lib/money.js';
	import { colorOf } from '#lib/palette.js';
	import { assignParts } from '#lib/shared.js';
	import { CUTS, cleanScenario, cutPlans, emptyScenario, simulate, topParts, type Scenario } from '#lib/sim.js';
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
	interface Frame {
		people: { id: number; name: string; color: string }[];
		categories: Category[];
		cells: Cell[];
		expenses: Expense[];
		money: { personId: number; income: number; received: number; passed: number }[];
	}
	let data = $state<Frame | null>(null);
	let problem = $state<string | null>(null);
	let toast = $state<string | null>(null);

	async function load(m = ui.month) {
		ui.month = m;
		problem = null;
		try {
			data = await api(`/api/frame?m=${m}`);
			sc = readScenario(m);
		} catch (e) {
			problem = (e as Error).message;
		}
	}
	onMount(() => {
		load();
		try {
			if (localStorage.getItem(MODE) === 'whom') mode = 'whom';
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
			if (!next.out.length && !Object.keys(next.cut).length) localStorage.removeItem(KEY(ui.month));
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
	const amountOf = (id: number) => cells.filter((c) => c.categoryId === id && shownIds.has(c.personId)).reduce((n, c) => n + (c.fact ?? 0), 0);
	const rows = $derived(leaves.map((c) => ({ id: c.id, groupId: c.parentId, amount: amountOf(c.id) })).filter((r) => r.amount !== 0));
	const res = $derived(simulate(rows, sc));
	const afterOf = (id: number) => res.rows.find((r) => r.id === id)?.after ?? 0;
	const name = (id: number | null) => (id === null || id === 0 ? t('sum.loose') : (data?.categories.find((c) => c.id === id)?.name ?? ''));
	/** income without what the other passed; as paid, what was passed between the two moves it from one to the other */
	const income = $derived(shown.reduce((n, p) => {
		const m = data?.money.find((x) => x.personId === p.id);
		return n + (m ? (mode === 'paid' ? m.income - m.passed : m.income - m.received) : 0);
	}, 0));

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
	const scale = $derived(Math.max(1, res.before, income));
	const pctOf = (n: number, of: number) => (of > 0 ? Math.round((n / of) * 100) : 0);
	const less = $derived(res.before - res.after);

	// ── what changed: a conclusion for the diary, the cuts for the next month's plan ──────────────────────────────
	const next = $derived(addMonths(ui.month, 1));
	const changeText = (c: (typeof res.changes)[number]) => (c.kind === 'out' ? `${t('sim.without')} «${name(c.id)}»` : `«${name(c.id)}» −${c.pct}%`);
	/** a group left out whole reads as one line, not as each of its categories */
	const changes = $derived.by(() => {
		const out: { key: string; label: string; pct?: number; less: number }[] = [];
		const done = new Set<number>();
		for (const g of groups) {
			const ids = g.items.map((r) => r.id);
			if (g.id !== 0 && ids.length > 1 && ids.every(isOut)) {
				out.push({ key: `g${g.id}`, label: `${t('sim.without')} «${g.name}»`, less: g.before - g.after });
				ids.forEach((i) => done.add(i));
			}
		}
		for (const c of res.changes) if (!done.has(c.id)) out.push({ key: `c${c.id}`, label: c.kind === 'out' ? changeText(c) : `«${name(c.id)}»`, pct: c.kind === 'cut' ? c.pct : undefined, less: c.less });
		return out.sort((a, b) => b.less - a.less);
	});
	const shekels = (n: number) => fmt(Math.round(n / 100) * 100, i18n.locale);
	function toDiary() {
		const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
		const lines = changes.map((c) => `<li>${esc(c.label)}${c.pct ? ` −${c.pct}%` : ''}: −${shekels(c.less)}</li>`).join('');
		const who = ui.view === 'all' ? t('view.all') : (shown[0]?.name ?? '');
		const body = `<p><b>${esc(t('sim.title'))} · ${esc(monthName(ui.month))} · ${esc(who)}</b></p><p>${esc(t('sim.asis'))}: ${shekels(res.before)} → ${esc(t('sim.scenario'))}: ${shekels(res.after)} (−${shekels(less)})</p>${lines ? `<ul>${lines}</ul>` : ''}<p></p>`;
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
			{#if income > 0}<span class="inc" class:end={income / scale > 0.75} style:left="{(income / scale) * 100}%" aria-hidden="true">{#if which === 'after'}<small>{t('sim.incomeMark')}</small>{/if}</span>{/if}
		</span>
		<span class="bsum"><Money value={total} cents="none" /></span>
	</div>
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

	<section class="card hero" aria-label={t('sim.scenario')}>
		<div class="seg2" role="radiogroup" aria-label={t('bal.by')}>
			<button role="radio" aria-checked={mode === 'paid'} class:on={mode === 'paid'} onclick={() => setMode('paid')}>{t('part.paid')}</button>
			<button role="radio" aria-checked={mode === 'whom'} class:on={mode === 'whom'} onclick={() => setMode('whom')}>{t('part.whom')}</button>
		</div>
		<p class="cap">{t('sim.scenario')}</p>
		<p class="big"><Money value={res.after} cents="none" /></p>
		{#if less}<p class="was">{t('sim.was')} <Money value={res.before} cents="none" /> · <b class="up num">−<Money value={less} cents="none" /> ({pctOf(less, res.before)}%)</b></p>{/if}
		<dl class="kpi">
			<div><dt>{t('sum.income')}</dt><dd><Money value={income} cents="none" /></dd></div>
			<div><dt>{t('bal.rest')} · {t('sim.asis')}</dt><dd class={income - res.before < 0 ? 'down' : 'up'}><Money value={income - res.before} cents="none" sign /></dd></div>
			<div><dt>{t('bal.rest')} · {t('sim.scenario')}</dt><dd class={income - res.after < 0 ? 'down' : 'up'}><Money value={income - res.after} cents="none" sign /></dd></div>
		</dl>
	</section>

	{#if !rows.length}
		<p class="note">{t('sum.empty')}</p>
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

		<section class="card" use:foldable={'sim:changes'} aria-label={t('sim.changes')}>
			<h2>{t('sim.changes')} <HelpIcon topic="sim.next" /></h2>
			{#if !res.changes.length}
				<p class="muted">{t('sim.none')}</p>
			{:else}
				<ul class="changes">
					{#each changes as c (c.key)}
						<li><span><bdi>{c.label}</bdi>{#if c.pct} <span class="num">−{c.pct}%</span>{/if}</span><span class="n">−<Money value={c.less} cents="none" /></span></li>
					{/each}
					<li class="tot"><span>{t('frame.total')}</span><span class="n">−<Money value={less} cents="none" /></span></li>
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
									<li class:off={out}>
										<div class="row">
											<input type="checkbox" checked={!out} aria-label="{t('sim.include')}: {name(r.id)}" onchange={(e) => setOut([r.id], !e.currentTarget.checked)} />
											<bdi class="bidi cname">{name(r.id)}</bdi>
											<span class="amt">{#if afterOf(r.id) !== r.amount}<s><Money value={r.amount} cents="none" /></s>{/if}<Money value={afterOf(r.id)} cents="none" /></span>
										</div>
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
	.changes {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.changes li {
		display: flex;
		justify-content: space-between;
		gap: 10px;
		padding: 6px 0;
		border-bottom: 1px solid var(--line);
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
	}
</style>
