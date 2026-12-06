<script lang="ts">
	import { onMount } from 'svelte';
	import Money from './Money.svelte';
	import HelpIcon from './help/HelpIcon.svelte';
	import { foldable } from './fold.js';
	import { t } from './i18n.svelte.js';

	/**
	 * The month's balance, first on the frame (the owner 6.12.2026: «не хватает баланса между доходами и расходами,
	 * для каждого и для всех вместе; по расходам карточки или после оплаты „за кого“… свёртываемый и на первом
	 * месте»): each person's income against the expenses, and the family's; the expenses as they were paid, or by
	 * whom they were for — a part paid for the other is the other's, a part for someone outside the budget leaves.
	 */
	export interface BalanceCol {
		key: string;
		name: string;
		tint?: string;
		/** income, without what the other person passed */
		income: number;
		/** money passed between the two: received less passed (0 for the family — it stays inside) */
		moved: number;
		plan: number;
		paid: number;
		whom: number;
	}
	interface Props {
		cols: BalanceCol[];
		/** what the month's balance says has left the accounts, for the ones shown; and the expenses written for them */
		charged: number;
		fact: number;
		/** parts paid for someone outside the budget: in «за кого» they are not the family's spending */
		outside: number;
		future: number;
		/** the two ways differ only when the month has parts */
		anyParts: boolean;
	}
	let { cols, charged, fact, outside, future, anyParts }: Props = $props();

	const KEY = 'finances-balance-mode';
	let mode = $state<'paid' | 'whom'>('paid');
	onMount(() => {
		try {
			if (localStorage.getItem(KEY) === 'whom') mode = 'whom';
		} catch {
			/* a private window */
		}
	});
	function setMode(m: 'paid' | 'whom') {
		mode = m;
		try {
			localStorage.setItem(KEY, m);
		} catch {
			/* a private window */
		}
	}
	const spent = (c: BalanceCol) => (mode === 'whom' ? c.whom : c.paid);
	/**
	 * «Как платили» is the money: what one passed to the other (his part of a tax, into the common account the tax was
	 * paid from) has left the one and come to the other. «За кого» counts it by the parts of the records instead:
	 * the transfers between the two stay out, or the part would count twice.
	 */
	const anyMoved = $derived(cols.some((c) => c.moved !== 0));
	const showMoved = $derived(mode === 'paid' && anyMoved);
	const rest = (c: BalanceCol) => c.income - spent(c) + (mode === 'paid' ? c.moved : 0);
	const sign = (n: number) => (n > 0 ? 'up' : n < 0 ? 'down' : '');
	const pct = (c: BalanceCol) => {
		const base = c.income + (mode === 'paid' ? c.moved : 0);
		return base > 0 ? Math.round(((base - rest(c)) / base) * 100) : null;
	};
	const unsorted = $derived(charged - fact);
</script>

<section class="card mb" use:foldable={'cat:balance'} aria-label={t('bal.title')}>
	<header>
		<h2>{t('bal.title')} <HelpIcon topic="frame.balance" /></h2>
		<div class="seg" role="radiogroup" aria-label={t('bal.by')}>
			<button role="radio" aria-checked={mode === 'paid'} class:on={mode === 'paid'} onclick={() => setMode('paid')}>{t('part.paid')}</button>
			<button role="radio" aria-checked={mode === 'whom'} class:on={mode === 'whom'} onclick={() => setMode('whom')}>{t('part.whom')}</button>
		</div>
	</header>
	<div class="tbl" style:--n={cols.length}>
		<span></span>
		{#each cols as c (c.key)}<span class="ch" class:all={c.key === 'all'} style:--c={c.tint}>{#if c.tint}<span class="dot"></span>{/if}<bdi>{c.name}</bdi></span>{/each}

		<span class="rh">{t('sum.income')}</span>
		{#each cols as c (c.key)}<span class="n" class:all={c.key === 'all'}><Money value={c.income} /></span>{/each}

		<span class="rh">{t('sum.spent')}</span>
		{#each cols as c (c.key)}<span class="n" class:all={c.key === 'all'}><Money value={spent(c)} /></span>{/each}

		{#if showMoved}
			<span class="rh">{t('bal.moved')}</span>
			{#each cols as c (c.key)}<span class="n" class:all={c.key === 'all'}>{#if c.key === 'all'}<span class="dash">—</span>{:else}<Money value={c.moved} sign />{/if}</span>{/each}
		{/if}

		<span class="rh main">{t('bal.rest')}</span>
		{#each cols as c (c.key)}<span class="n main {sign(rest(c))}" class:all={c.key === 'all'}><Money value={rest(c)} sign /></span>{/each}

		<span class="rh"></span>
		{#each cols as c (c.key)}
			{@const p = pct(c)}
			<span class="meter" class:all={c.key === 'all'} title={p === null ? undefined : `${t('bal.share')}: ${p}%`}>
				<span class="track">{#if p !== null}<i class:over={p > 100} style:width="{Math.min(100, p)}%"></i>{/if}</span>
				<small class="num">{p === null ? '—' : `${p}%`}</small>
			</span>
		{/each}

		<span class="rh sep">{t('frame.plan')}</span>
		{#each cols as c (c.key)}<span class="n quiet sep" class:all={c.key === 'all'}><Money value={c.plan} /></span>{/each}

		<span class="rh">{t('bal.byPlan')}</span>
		{#each cols as c (c.key)}<span class="n quiet {sign(c.income - c.plan)}" class:all={c.key === 'all'}><Money value={c.income - c.plan} sign /></span>{/each}
	</div>
	{#if cols.some((c) => c.key !== 'all' && !c.income)}<p class="note">{t('frame.noIncome')}</p>{/if}
	{#if mode === 'whom' && anyMoved}<p class="note">{anyParts ? t('bal.movedOut') : t('bal.movedNoParts')}</p>{/if}
	{#if mode === 'whom' && outside}<p class="note">{t('bal.outside')}: <Money value={outside} /></p>{/if}
	{#if mode === 'whom' && !anyParts && !anyMoved}<p class="note">{t('bal.noParts')}</p>{/if}
	{#if charged}
		<p class="note">
			{t('frame.charged')}: <Money value={charged} />{#if unsorted} — <Money value={Math.abs(unsorted)} /> {unsorted > 0 ? t('frame.unsorted') : t('frame.oversorted')}{/if}
			<HelpIcon topic="frame.charged" size={15} />
		</p>
	{/if}
	{#if future}<p class="note"><a href="/future">{t('frame.future')}</a>: <Money value={future} /></p>{/if}
</section>

<style>
	.mb {
		margin-bottom: 12px;
		padding: 12px 14px;
		border-radius: var(--r);
		background: var(--surface);
	}
	header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		flex-wrap: wrap;
		gap: 8px;
		margin-bottom: 8px;
	}
	h2 {
		display: flex;
		align-items: center;
		gap: 6px;
		margin: 0;
		font-size: 18px;
	}
	.seg {
		display: flex;
		gap: 2px;
		padding: 2px;
		border-radius: 10px;
		background: var(--surface-2);
	}
	.seg button {
		min-height: 32px;
		padding: 0 10px;
		border: none;
		border-radius: 8px;
		background: none;
		color: var(--muted);
		font-size: 13px;
		cursor: pointer;
	}
	.seg button.on {
		background: var(--surface);
		color: var(--text);
		font-weight: 600;
	}
	.tbl {
		display: grid;
		grid-template-columns: minmax(5.5em, 1fr) repeat(var(--n), minmax(0, 8.5em));
		align-items: center;
		/* on a wide screen the figures stay near their names */
		max-width: 680px;
		column-gap: 14px;
		row-gap: 4px;
	}
	.ch {
		display: flex;
		align-items: center;
		justify-content: flex-end;
		gap: 5px;
		min-width: 0;
		font-size: 13px;
		font-weight: 600;
		color: var(--muted);
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
	}
	.ch.all {
		color: var(--text);
	}
	.dot {
		flex: none;
		width: 8px;
		height: 8px;
		border-radius: 50%;
		background: var(--c);
	}
	.rh {
		font-size: 13.5px;
		line-height: 1.2;
		color: var(--muted);
	}
	.rh.main {
		color: var(--text);
		font-weight: 700;
	}
	/* figures stand on the right edge in both languages: their decimal points line up */
	.n {
		text-align: right;
		direction: ltr;
		min-width: 0;
	}
	.n.main {
		font-weight: 700;
		font-size: clamp(14px, 3.9vw, 17px);
	}
	.n.quiet {
		color: var(--muted);
		font-size: 14px;
	}
	.n.quiet.up,
	.n.quiet.down {
		opacity: 0.85;
	}
	.all {
		font-weight: 600;
	}
	.sep {
		margin-top: 6px;
		padding-top: 6px;
		border-top: 1px dashed var(--line);
	}
	.meter {
		display: flex;
		align-items: center;
		gap: 6px;
		direction: ltr;
		min-width: 0;
	}
	.track {
		flex: 1;
		height: 4px;
		border-radius: 2px;
		background: var(--surface-2);
		overflow: hidden;
	}
	.track i {
		display: block;
		height: 100%;
		border-radius: 2px;
		background: var(--muted);
	}
	.track i.over {
		background: var(--down);
	}
	.meter small {
		color: var(--muted);
		font-size: 11px;
	}
	.dash {
		color: var(--muted);
	}
	.note {
		margin: 8px 0 0;
		font-size: 13px;
		color: var(--muted);
	}
	.up {
		color: var(--up);
	}
	.down {
		color: var(--down);
	}
</style>
