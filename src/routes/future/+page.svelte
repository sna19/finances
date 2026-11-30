<script lang="ts">
	import { onMount } from 'svelte';
	import Plus from '@lucide/svelte/icons/plus';
	import Check from '@lucide/svelte/icons/check';
	import Repeat from '@lucide/svelte/icons/repeat';
	import ViewSwitch from '#lib/ViewSwitch.svelte';
	import HelpIcon from '#lib/help/HelpIcon.svelte';
	import { ahead, goalsTotal, planOf, type Goal, type GoalPlan, type GoalsTotal } from '#lib/goals.js';
	import { fmt, thisMonth } from '#lib/money.js';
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
	let data = $state<{ people: Person[]; goals: Goal[] } | null>(null);
	let problem = $state<string | null>(null);
	const now = thisMonth();
	type Form = { id: number | null; personId: number; name: string; kind: 'yearly' | 'once'; mm: string; yyyy: string; amountExpr: string; savedExpr: string; note: string };
	let form = $state<Form | null>(null);
	let formError = $state<string | null>(null);

	const person = (id: number) => data?.people.find((p) => p.id === id);
	const tint = (p: Person | undefined) => (p ? colorOf(p.color)[ui.dark ? 'dark' : 'light'] : 'var(--muted)');
	const shownPeople = $derived((data?.people ?? []).filter((p) => ui.view === 'all' || p.id === ui.view));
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
	onMount(() => act());

	function edit(g: Goal | null, personId?: number) {
		formError = null;
		form = g
			? { id: g.id, personId: g.personId, name: g.name, kind: g.kind, mm: g.kind === 'yearly' ? g.due : g.due.slice(5), yyyy: g.kind === 'once' ? g.due.slice(0, 4) : now.slice(0, 4), amountExpr: g.amountExpr ?? String(g.amount / 100), savedExpr: g.savedExpr ?? (g.saved ? String(g.saved / 100) : ''), note: g.note ?? '' }
			: { id: null, personId: personId ?? data!.people[0].id, name: '', kind: 'yearly', mm: now.slice(5), yyyy: now.slice(0, 4), amountExpr: '', savedExpr: '', note: '' };
	}
	async function save() {
		if (!form) return;
		const f = form;
		const body = { action: 'save', ...(f.id ? { id: f.id } : {}), personId: f.personId, name: f.name, kind: f.kind, due: f.kind === 'yearly' ? f.mm : `${f.yyyy}-${f.mm}`, amountExpr: f.amountExpr, savedExpr: f.savedExpr, note: f.note };
		if (await act(body)) form = null;
	}
	async function finish(action: 'pay' | 'delete') {
		if (form?.id && (await act({ action, id: form.id, now }))) form = null;
	}
	const when = (p: GoalPlan) => (p.monthsLeft < 0 ? t('future.overdue') : p.monthsLeft === 0 ? t('future.dueNow') : `${t('future.left')} ${p.monthsLeft}`);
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
				<span class="gname">{#if g.kind === 'yearly'}<Repeat size={13} />{/if}{g.name}</span>
				<b class="num">{fmt(g.amount, i18n.locale)}</b>
			</span>
			<span class="bar" aria-hidden="true"><i style:width="{pct}%"></i></span>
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
	{@const year = ahead(list, now)}
	{@const later = list.map((g) => planOf(g, now)).filter((x) => x.monthsLeft >= 12)}
	<section class="person" style:--c={tint(p)} aria-label={p.name}>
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
			{#each year as m (m.month)}
				<div class="month" class:blank={!m.items.length}>
					<h3><span>{monthName(m.month)}</span>{#if m.items.length}<span class="num">{fmt(m.total, i18n.locale)}</span>{:else}<span class="muted">—</span>{/if}</h3>
					{#if m.items.length}<ul>{#each m.items as x (x.goal.id)}{@render item(x)}{/each}</ul>{/if}
				</div>
			{/each}
			{#if later.length}
				<div class="month">
					<h3><span>{monthName(later[0].due)} →</span></h3>
					<ul>{#each later as x (x.goal.id)}{@render item(x)}{/each}</ul>
				</div>
			{/if}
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
		<section class="card">
			<h2>{t('future.family')}</h2>
			{@render totals(family)}
		</section>
	{/if}
	<div class="blocks" class:two={shownPeople.length > 1}>
		{#each shownPeople as p (p.id)}{@render block(p)}{/each}
	</div>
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
			</div>
			<div class="pair">
				<label>{t('goal.month')}<select bind:value={f.mm}>{#each MONTHS as m (m)}<option value={m}>{mName(m)}</option>{/each}</select></label>
				{#if f.kind === 'once'}<label>{t('goal.year')}<select bind:value={f.yyyy}>{#each YEARS as y (y)}<option value={y}>{y}</option>{/each}</select></label>{/if}
			</div>
			<p class="lbl">{t('goal.who')}</p>
			<div class="seg" role="radiogroup">
				{#each data?.people ?? [] as p (p.id)}<button role="radio" aria-checked={f.personId === p.id} class:on={f.personId === p.id} onclick={() => (f.personId = p.id)}>{p.name}</button>{/each}
			</div>
			<label>{t('goal.saved')}<input class="num" bind:value={f.savedExpr} inputmode="text" autocomplete="off" placeholder="0" /></label>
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
	.month.blank {
		margin-top: 4px;
		padding-top: 4px;
		border-top: none;
	}
	.month h3 {
		display: flex;
		justify-content: space-between;
		gap: 8px;
		margin: 0 0 4px;
		font-size: 12px;
		font-weight: 700;
		letter-spacing: 0.04em;
		text-transform: uppercase;
		color: var(--c);
	}
	.blank h3 {
		color: var(--muted);
		font-weight: 400;
	}
	.muted {
		color: var(--muted);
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
</style>
