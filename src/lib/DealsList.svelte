<script lang="ts">
	import { onMount } from 'svelte';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import Check from '@lucide/svelte/icons/check';
	import CircleSlash from '@lucide/svelte/icons/circle-slash';
	import PenLine from '@lucide/svelte/icons/pen-line';
	import Money from './Money.svelte';
	import HelpIcon from './help/HelpIcon.svelte';
	import { foldable } from './fold.js';
	import type { Deal } from './installments.js';
	import { count, i18n, monthName, t } from './i18n.svelte.js';
	import { fmt } from './money.js';

	/**
	 * Every deal paid in parts (the owner 6.12.2026: «покажется списком всех оплат в рассрочку текущих — не выплаченных,
	 * чтобы я знал будущие расходы и сколько осталось»): on top — what is left to pay of all of them and what this month
	 * pays; each deal — its payment a month, how many are paid of how many, what is left and when it ends. A deal opens
	 * its payments month by month; one paid off early is closed here. The deals ended lately stand folded below.
	 */
	interface Props {
		deals: Deal[];
		/** the family's month now: what it pays */
		now: string;
		categories: { id: number; parentId: number | null; name: string }[];
		people: { id: number; name: string; tint: string }[];
		onClose: (ids: number[]) => Promise<unknown>;
	}
	let { deals, now, categories, people, onClose }: Props = $props();

	const live = $derived(deals.filter((d) => d.next));
	const ended = $derived(deals.filter((d) => !d.next));
	const left = $derived(live.reduce((n, d) => n + d.left, 0));
	/** what the deals take of a month now: each one's next payment */
	const monthly = $derived(live.reduce((n, d) => n + (d.next?.amount ?? 0), 0));
	const path = (id: number) => {
		const c = categories.find((x) => x.id === id);
		const g = c?.parentId != null ? categories.find((x) => x.id === c.parentId) : null;
		return c ? (g ? `${g.name} › ${c.name}` : c.name) : '';
	};
	const who = (id: number) => people.find((p) => p.id === id);
	const many = $derived(new Set(deals.map((d) => d.personId)).size > 1 || people.length > 1);
	let open = $state<string[]>([]);
	const toggle = (k: string) => (open = open.includes(k) ? open.filter((x) => x !== k) : [...open, k]);
	let closing = $state<string | null>(null);
	const shortMonth = (m: string) => new Intl.DateTimeFormat(i18n.locale, { month: 'short', year: '2-digit', timeZone: 'UTC' }).format(new Date(`${m}-01T00:00:00Z`));

	// «рассрочки» of a category in the frame leads here: the section opens even if it was folded
	let card = $state<HTMLElement | null>(null);
	onMount(() => {
		if (location.hash === '#installments' && card) {
			if (card.hasAttribute('data-folded')) card.querySelector<HTMLElement>('.foldbtn')?.click();
			card.scrollIntoView({ block: 'start' });
		}
	});
</script>

{#snippet deal(d: Deal)}
	{@const p = who(d.personId)}
	{@const isOpen = open.includes(d.key)}
	<li class:ended={!d.next}>
		<button class="row" aria-expanded={isOpen} onclick={() => toggle(d.key)}>
			<span class="top">
				{#if many}<span class="dot" style:--c={p?.tint} title={p?.name}></span>{/if}
				<bdi class="name">{d.merchant}</bdi>
				{#if d.manual}<span class="tag" title={t('deal.manual')}><PenLine size={12} /></span>{/if}
				<span class="left">{#if d.next}<Money value={d.left} cents="none" />{:else}<Check size={15} />{/if}</span>
				<ChevronDown size={16} class={isOpen ? 'chev open' : 'chev'} />
			</span>
			<span class="sub"><bdi>{path(d.categoryId)}</bdi>{#if d.card} · <span class="num">••{d.card}</span>{/if}{#if d.next} · <span class="num">{fmt(Math.round(d.next.amount / 100) * 100, i18n.locale)}</span> {t('deal.perMonth')} · {t('deal.until')} {shortMonth(d.last)}{/if}</span>
			<!-- the payments as blocks: paid filled; past two dozen — one bar -->
			<span class="meter" role="img" aria-label="{t('deal.paid')}: {d.paid} / {d.of}">
				{#if d.of <= 24}
					{#each Array(d.of) as _, i (i)}<i class:on={i < d.paid}></i>{/each}
				{:else}
					<i class="bar"><b style:width="{(d.paid / d.of) * 100}%"></b></i>
				{/if}
				<small class="num">{d.paid}/{d.of}</small>
			</span>
		</button>
		{#if isOpen}
			<ul class="pays">
				{#if d.payments[0] && d.payments[0].n > 1}
					<!-- the payments before the first waited for came with the statement that told of the deal -->
					<li><span class="num n">{d.payments[0].n > 2 ? `1–${d.payments[0].n - 1}` : '1'}/{d.of}</span><span class="m">{t('deal.before')}</span><span class="st"><Check size={14} /></span><span class="a"></span></li>
				{/if}
				{#each d.payments as x (x.id)}
					<li class:now={x.month === now}>
						<span class="num n">{x.n}/{d.of}</span>
						<span class="m">{monthName(x.month)}</span>
						<span class="st">{#if x.status === 'paid'}<Check size={14} aria-label={t('deal.came')} />{/if}</span>
						<span class="a"><Money value={x.amount} /></span>
					</li>
				{/each}
			</ul>
			{#if d.total}<p class="muted">{t('deal.total')}: <Money value={d.total} /></p>{/if}
			{#if d.next}
				{#if closing === d.key}
					<p class="confirm">
						{t('deal.close.ask')}
						<button class="danger" onclick={async () => (await onClose(d.payments.filter((x) => x.status === 'open').map((x) => x.id)), (closing = null))}>{t('deal.close')}</button>
						<button class="plain" onclick={() => (closing = null)}>{t('cancel')}</button>
					</p>
				{:else}
					<button class="plain closeb" onclick={() => (closing = d.key)}><CircleSlash size={15} /> {t('deal.close')}</button>
				{/if}
			{/if}
		{/if}
	</li>
{/snippet}

<section class="card" id="installments" bind:this={card} use:foldable={'fut:deals'} aria-label={t('deal.title')}>
	<h2>{t('deal.title')} <HelpIcon topic="future.deals" /></h2>
	{#if !deals.length}
		<p class="muted">{t('deal.none')}</p>
	{:else}
		<dl class="kpi">
			<div><dt>{t('deal.left')}</dt><dd><Money value={left} cents="none" /></dd></div>
			<div><dt>{t('deal.thisMonth')}</dt><dd><Money value={monthly} cents="none" /></dd></div>
			<div><dt>{t('deal.count')}</dt><dd class="num">{live.length}</dd></div>
		</dl>
		<ul class="deals">
			{#each live as d (d.key)}{@render deal(d)}{/each}
		</ul>
		{#if ended.length}
			<details class="ended">
				<summary>{t('deal.ended')} · {count(ended.length, 'deal.n')}</summary>
				<ul class="deals">
					{#each ended as d (d.key)}{@render deal(d)}{/each}
				</ul>
			</details>
		{/if}
	{/if}
</section>

<style>
	.card {
		margin-bottom: 12px;
		padding: 12px 14px;
		border-radius: var(--r);
		background: var(--surface);
		scroll-margin-top: 70px;
	}
	h2 {
		display: flex;
		align-items: center;
		gap: 6px;
		margin: 0 0 10px;
		font-size: 18px;
	}
	.muted {
		margin: 4px 0;
		color: var(--muted);
		font-size: 13px;
	}
	.kpi {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 8px;
		max-width: 640px;
		margin: 0 0 6px;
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
	.deals {
		max-width: 640px;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.deals > li {
		border-top: 1px solid var(--line);
	}
	.row {
		display: flex;
		flex-direction: column;
		gap: 3px;
		width: 100%;
		padding: 10px 0;
		border: none;
		background: none;
		color: var(--text);
		font: inherit;
		text-align: start;
		cursor: pointer;
	}
	.top {
		display: flex;
		align-items: center;
		gap: 6px;
		min-width: 0;
	}
	.name {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-weight: 600;
	}
	.left {
		direction: ltr;
		white-space: nowrap;
		font-weight: 700;
	}
	.ended .left {
		color: var(--up);
	}
	.top :global(.chev) {
		flex: none;
		color: var(--muted);
		transition: transform 0.15s;
	}
	.top :global(.chev.open) {
		transform: rotate(180deg);
	}
	.tag {
		display: inline-flex;
		color: var(--muted);
	}
	.dot {
		flex: none;
		width: 8px;
		height: 8px;
		border-radius: 50%;
		background: var(--c);
	}
	.sub {
		font-size: 13px;
		color: var(--muted);
		overflow-wrap: anywhere;
	}
	/* the payments: a block each, paid ones filled in the one hue of «already» */
	.meter {
		display: flex;
		align-items: center;
		gap: 2px;
		margin-top: 2px;
		direction: ltr;
	}
	.meter i {
		flex: 1;
		max-width: 26px;
		height: 8px;
		border-radius: 2px;
		background: var(--surface-2);
		box-shadow: inset 0 0 0 1px var(--line);
	}
	.meter i.on {
		background: #2a78d6;
		box-shadow: none;
	}
	.meter i.bar {
		position: relative;
		max-width: none;
		overflow: hidden;
	}
	.meter i.bar b {
		position: absolute;
		inset-block: 0;
		left: 0;
		background: #2a78d6;
	}
	.meter small {
		margin-left: 6px;
		font-size: 12px;
		color: var(--muted);
	}
	@media (prefers-color-scheme: dark) {
		.meter i.on,
		.meter i.bar b {
			background: #3987e5;
		}
	}
	.pays {
		margin: 0 0 6px;
		padding: 0;
		list-style: none;
		font-size: 14px;
	}
	.pays li {
		display: grid;
		grid-template-columns: 3.2em minmax(0, 1fr) 20px auto;
		align-items: center;
		gap: 8px;
		min-height: 34px;
		border-top: 1px dashed var(--line);
	}
	.pays li.now {
		font-weight: 600;
	}
	.pays .n {
		color: var(--muted);
		font-size: 12px;
	}
	.pays .st {
		color: var(--up);
	}
	.pays .a {
		direction: ltr;
		text-align: right;
		white-space: nowrap;
	}
	.plain {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-height: 40px;
		padding: 0 10px;
		border: none;
		background: none;
		color: var(--muted);
		font: inherit;
		font-size: 14px;
		cursor: pointer;
	}
	.closeb {
		margin-bottom: 6px;
	}
	.confirm {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px;
		margin: 4px 0 10px;
		font-size: 14px;
	}
	.danger {
		min-height: 36px;
		padding: 0 12px;
		border: 1px solid var(--down);
		border-radius: 10px;
		background: none;
		color: var(--down);
		font: inherit;
		cursor: pointer;
	}
	.ended {
		max-width: 640px;
		margin-top: 8px;
	}
	.ended summary {
		min-height: 36px;
		display: flex;
		align-items: center;
		color: var(--muted);
		font-size: 14px;
		cursor: pointer;
	}
	li.ended .name {
		color: var(--muted);
	}
	@media (max-width: 480px) {
		.kpi {
			grid-template-columns: 1fr 1fr;
		}
		.kpi div:last-child {
			display: none;
		}
	}
</style>
