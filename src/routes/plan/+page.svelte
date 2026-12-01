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
	import HelpIcon from '#lib/help/HelpIcon.svelte';
	import MonthNav from '#lib/MonthNav.svelte';
	import Money from '#lib/Money.svelte';
	import MoneyInput from '#lib/MoneyInput.svelte';
	import { api, ui } from '#lib/ui.svelte.js';
	import { isMonth } from '#lib/money.js';
	import { planOrder, planTotals, sharesOf, type PlanItem } from '#lib/plan.js';
	import { colorOf } from '#lib/palette.js';
	import { monthName, t } from '#lib/i18n.svelte.js';

	/**
	 * The month's planner (owner 1.12.2026: «планировщик месяца. Будущие расходы. Пополам. Я оплачиваю. Она
	 * оплачивает»): what is to be paid in a month and who pays each payment — halves, or one of the two — with what
	 * that makes for each of them, what is already paid and what is still ahead.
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
	}
	let month = $state(ui.month);
	let data = $state<Data | null>(null);
	let problem = $state<string | null>(null);
	let more = $state<PlanItem | null>(null);
	let note = $state('');
	// the new payment: what, how much, who — the choice of «who» stays for the next one
	let name = $state('');
	let expr = $state('');
	let who = $state<number | 'split'>('split');

	const ids = $derived(data?.people.map((p) => p.id) ?? []);
	const items = $derived((data?.items ?? []).slice().sort(planOrder));
	const ahead = $derived(items.filter((i) => !i.done));
	const paid = $derived(items.filter((i) => i.done));
	const totals = $derived(planTotals(data?.items ?? [], ids));
	const person = (id: number | null) => data?.people.find((p) => p.id === id);
	const tint = (p: Person | undefined) => (p ? colorOf(p.color)[ui.dark ? 'dark' : 'light'] : 'var(--muted)');

	async function load(m = month) {
		try {
			data = await api(`/api/plan?m=${m}`);
			month = ui.month = m;
			problem = null;
			replaceState(`/plan?m=${m}`, {});
		} catch (e) {
			problem = (e as Error).message;
		}
	}
	onMount(() => {
		const m = page.url.searchParams.get('m');
		load(isMonth(m) ? m : ui.month);
	});
	function put(item: PlanItem) {
		if (!data) return;
		data.items = data.items.some((i) => i.id === item.id) ? data.items.map((i) => (i.id === item.id ? item : i)) : [...data.items, item];
		if (more?.id === item.id) more = item;
	}
	async function add(goalId?: number) {
		if (goalId === undefined && !name.trim() && !expr.trim()) return;
		try {
			const body = goalId === undefined ? { name, expr, who: who === 'split' ? 'split' : 'person', personId: who === 'split' ? null : who } : { goalId };
			put((await api('/api/plan', { action: 'add', month, ...body })).item);
			if (goalId === undefined) {
				name = expr = '';
				document.querySelector<HTMLInputElement>('#newname')?.focus();
			} else if (data) data.goals = data.goals.filter((g) => g.goalId !== goalId);
			problem = null;
		} catch (e) {
			problem = (e as Error).message;
		}
	}
	async function edit(id: number, patch: Record<string, unknown>): Promise<string | null> {
		try {
			put((await api('/api/plan', { action: 'edit', id, ...patch })).item);
			return null;
		} catch (e) {
			return (e as Error).message;
		}
	}
	async function change(id: number, patch: Record<string, unknown>) {
		const err = await edit(id, patch);
		if (err) problem = err;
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
	const setWho = (i: PlanItem, w: number | 'split') => change(i.id, w === 'split' ? { who: 'split' } : { who: 'person', personId: w });
	function openMore(i: PlanItem) {
		more = i;
		note = i.note ?? '';
	}
</script>

{#snippet whoPick(value: number | 'split', onPick: (w: number | 'split') => void, small: boolean)}
	<span class="who" class:small role="radiogroup" aria-label={t('plan.who')}>
		<button type="button" role="radio" aria-checked={value === 'split'} class:on={value === 'split'} onclick={() => onPick('split')}><span class="half"></span>{t('plan.split')}</button>
		{#each data?.people ?? [] as p (p.id)}
			<button type="button" role="radio" aria-checked={value === p.id} class:on={value === p.id} style:--c={tint(p)} onclick={() => onPick(p.id)}><span class="dot"></span>{p.name}</button>
		{/each}
	</span>
{/snippet}

{#snippet row(i: PlanItem)}
	{@const sh = sharesOf(i, ids)}
	<li class="item" class:done={i.done}>
		<button class="check" role="checkbox" aria-checked={i.done} aria-label="{t('plan.paid')}: {i.name}" onclick={() => change(i.id, { done: !i.done })}>{#if i.done}<Check size={15} />{/if}</button>
		<input class="name" value={i.name} placeholder={t('plan.what')} aria-label={t('plan.what')} onchange={(e) => change(i.id, { name: e.currentTarget.value })} />
		<button class="more" aria-label="{t('plan.more')}: {i.name}" onclick={() => openMore(i)}><Ellipsis size={16} /></button>
		<div class="pay">
			{@render whoPick(i.who === 'split' ? 'split' : (i.personId ?? 'split'), (w) => setWho(i, w), true)}
			<span class="amount"><MoneyInput value={i.amount} expr={i.amountExpr} label="{t('plan.amount')}: {i.name}" col="plan" onCommit={(text) => edit(i.id, { expr: text })} /></span>
		</div>
		{#if i.day || i.repeat || i.goalId || (i.who === 'split' && i.amount)}
			<p class="facts">
				{#if i.day}<span class="num">{String(i.day).padStart(2, '0')}.{month.slice(5)}</span>{/if}
				{#if i.repeat}<span class="ic" title={t('plan.repeat')}><Repeat size={12} /></span>{/if}
				{#if i.goalId}<span class="ic" title={t('plan.fromGoals')}><PiggyBank size={12} /></span>{/if}
				{#if i.who === 'split' && i.amount}<span class="each">{t('plan.each')} <Money value={sh[ids[0]] ?? 0} cents="auto" /></span>{/if}
			</p>
		{/if}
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
		<div class="tiles">
			{#each totals.people as p (p.id)}
				{@const who = person(p.id)}
				<div class="tile" style:--c={tint(who)}>
					<span class="lbl"><span class="dot"></span>{who?.name}</span>
					<b><Money value={p.left} /></b>
					<small>{#if p.paid}{t('plan.paid')} <Money value={p.paid} cents="auto" /> {t('plan.of')} <Money value={p.total} cents="auto" />{:else}{t('plan.left')}{/if}</small>
				</div>
			{/each}
			<div class="tile all">
				<span class="lbl">{t('plan.total')}</span>
				<b><Money value={totals.left} /></b>
				<small>{#if totals.paid}{t('plan.paid')} <Money value={totals.paid} cents="auto" /> {t('plan.of')} <Money value={totals.total} cents="auto" />{:else}{t('plan.left')}{/if}</small>
			</div>
		</div>
		{#if totals.total > 0}
			<div class="bar" role="img" aria-label={totals.people.map((p) => `${person(p.id)?.name} ${Math.round((p.total / totals.total) * 100)}%`).join(', ')}>
				{#each totals.people.filter((p) => p.total > 0) as p (p.id)}<span style:flex-grow={p.total} style:background={tint(person(p.id))}></span>{/each}
			</div>
			{#if totals.shared}<p class="muted small">{t('plan.shared')}: <Money value={totals.shared} cents="auto" /></p>{/if}
		{/if}
	</section>

	<form class="card new" onsubmit={(e) => (e.preventDefault(), add())}>
		<div class="fields">
			<input id="newname" bind:value={name} placeholder={t('plan.what')} aria-label={t('plan.what')} maxlength="120" enterkeyhint="next" />
			<input class="num amt" bind:value={expr} placeholder={t('plan.amount')} aria-label={t('plan.amount')} inputmode="text" autocomplete="off" enterkeyhint="done" />
			<button class="primary" aria-label={t('plan.add')} title={t('plan.add')} disabled={!name.trim() && !expr.trim()}><Plus size={20} /></button>
		</div>
		<div class="wholine">{@render whoPick(who, (w) => (who = w), false)} <HelpIcon topic="plan.who" size={16} /></div>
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

	{#if items.length}
		<section class="card list">
			<ul>
				{#each ahead as i (i.id)}{@render row(i)}{/each}
			</ul>
			{#if paid.length}
				<h3>{t('plan.doneHead')} · {paid.length}</h3>
				<ul>
					{#each paid as i (i.id)}{@render row(i)}{/each}
				</ul>
			{/if}
		</section>
	{:else}
		<p class="muted empty">{t('plan.empty')}</p>
	{/if}
{/if}

{#if more}
	{@const i = more}
	<div class="backdrop" role="presentation" onclick={() => (more = null)}></div>
	<div class="sheet" role="dialog" aria-label={i.name || t('plan.more')}>
		<header><b>{i.name || t('plan.more')}</b><button class="link" onclick={() => (more = null)}>{t('done')}</button></header>
		<p class="lbl">{t('plan.who')}</p>
		{@render whoPick(i.who === 'split' ? 'split' : (i.personId ?? 'split'), (w) => setWho(i, w), false)}
		<label class="lbl" for="pday">{t('plan.day')}</label>
		<input id="pday" class="num" inputmode="numeric" value={i.day ?? ''} placeholder="—" onchange={(e) => change(i.id, { day: e.currentTarget.value.trim() })} />
		<label class="checkline"><input type="checkbox" checked={i.repeat} onchange={(e) => change(i.id, { repeat: e.currentTarget.checked })} /> {t('plan.repeat')}</label>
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
	/* what each of the two has ahead, and all of it */
	.tiles {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 8px;
	}
	.tile {
		display: flex;
		flex-direction: column;
		gap: 2px;
		min-width: 0;
		padding: 10px;
		border-radius: 10px;
		background: var(--bg);
		border-top: 3px solid var(--c, var(--line));
	}
	.tile .lbl {
		display: flex;
		align-items: center;
		gap: 6px;
		overflow: hidden;
		font-size: 13px;
		font-weight: 600;
		white-space: nowrap;
	}
	.tile b {
		font-size: 18px;
		font-weight: 800;
		letter-spacing: -0.01em;
	}
	.tile small {
		font-size: 11px;
		color: var(--muted);
	}
	/* one whole split between the two: the gap of the surface does the separating */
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
	.new .fields {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 6.6em 44px;
		gap: 8px;
	}
	.wholine {
		display: flex;
		align-items: center;
		gap: 6px;
		min-width: 0;
		margin-top: 10px;
	}
	.new input,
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
		gap: 6px;
		min-height: 42px;
		padding: 0;
		border: none;
		border-radius: 10px;
		background: var(--accent);
		color: var(--accent-text);
		font-weight: 700;
		cursor: pointer;
	}
	.primary:disabled {
		opacity: 0.4;
	}
	/* who pays: halves, or one of the two — one tap */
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
	.who.small button {
		min-height: 26px;
		padding: 0 9px;
		font-size: 12px;
		color: var(--muted);
	}
	.who.small button.on {
		color: var(--text);
	}
	.who.small button:not(.on) {
		border-color: transparent;
	}
	.half {
		width: 10px;
		height: 10px;
		border-radius: 50%;
		border: 1.5px solid currentColor;
		background: linear-gradient(90deg, currentColor 50%, transparent 50%);
	}
	.bring {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px;
		margin: 0 2px 12px;
	}
	.bring .small {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		margin: 0;
	}
	.bring button {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-height: 32px;
		padding: 0 12px;
		border: 1px dashed var(--line);
		border-radius: 999px;
		background: var(--surface);
		font-size: 13px;
		cursor: pointer;
	}
	.list {
		padding-block: 6px;
	}
	ul {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.list h3 {
		margin: 12px 0 0;
		padding-top: 10px;
		border-top: 1px solid var(--line);
		font-size: 12px;
		font-weight: 700;
		letter-spacing: 0.04em;
		text-transform: uppercase;
		color: var(--muted);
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
		font-size: 16px;
		border: 1px solid transparent;
		border-radius: 8px;
		background: none;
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
	/* who pays at the start of the line, the sum at its end: the sums stand in one column down the list */
	.pay {
		grid-column: 2 / 4;
		display: grid;
		grid-template-columns: minmax(0, 1fr) 7.4em;
		align-items: center;
		gap: 6px;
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
	.ic {
		display: inline-flex;
	}
	.each {
		white-space: nowrap;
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
	.checkline {
		display: flex;
		align-items: center;
		gap: 8px;
		min-height: 40px;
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
		.tile b {
			font-size: 16px;
		}
		.tile {
			padding: 8px;
		}
	}
</style>
