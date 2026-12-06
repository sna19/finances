<script lang="ts">
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import ChevronsDownUp from '@lucide/svelte/icons/chevrons-down-up';
	import ChevronsUpDown from '@lucide/svelte/icons/chevrons-up-down';
	import ReceiptText from '@lucide/svelte/icons/receipt-text';
	import HelpIcon from './help/HelpIcon.svelte';
	import Money from './Money.svelte';
	import type { Category, Cell } from './frame.js';
	import { monthName, t } from './i18n.svelte.js';
	import { planOf, type Expense } from './month.js';
	import { assignParts } from './shared.js';

	/**
	 * The month told, not typed into (the owner, 6.12.2026: «разобрать… какие категории были, как всё происходило в
	 * месяце и что получилось… чисто показать категорию и сумму»; each of the two is shown their own expenses): the groups as a tree, the largest first, each with its sum and its share of the month; a category
	 * under its group with its sum and how it stood against its plan. One person's month, or both — then the bars
	 * show whose part is whose. Read-only: the numbers are typed in the table.
	 */
	interface Props {
		month: string;
		categories: Category[];
		cells: Cell[];
		/** the month's records: their parts for someone else turn the view from «who paid» to «whom it was for» */
		expenses?: Expense[];
		/** the people shown: one, or both */
		people: { id: number; name: string; tint: string }[];
		/** a category's records in the journal */
		onRecords?: (categoryId: number) => void;
		hasRecords?: (categoryId: number) => boolean;
	}
	let { month, categories, cells: paidCells, expenses = [], people, onRecords, hasRecords }: Props = $props();

	/** «как платили» — as the bank charged, as the table shows; «за кого» — each part with whom it was for */
	let mode = $state<'paid' | 'whom'>('paid');
	const anyParts = $derived(expenses.some((e) => e.parts?.length));
	const parted = $derived(assignParts(paidCells, expenses));
	const cells = $derived(mode === 'whom' && anyParts ? parted.cells : paidCells);
	const outside = $derived(mode === 'whom' && anyParts ? parted.outside.filter((o) => ids.includes(o.payerId)) : []);
	const catName = (id: number) => categories.find((c) => c.id === id)?.name ?? '';

	const ids = $derived(people.map((p) => p.id));
	interface Line {
		id: number;
		name: string;
		/** each person's fact, in the order of `people` */
		parts: number[];
		fact: number;
		plan: number;
	}
	const lineOf = (c: Category): Line => {
		const mine = cells.filter((x) => x.categoryId === c.id && ids.includes(x.personId));
		const parts = ids.map((pid) => mine.filter((x) => x.personId === pid).reduce((n, x) => n + (x.fact ?? 0), 0));
		return { id: c.id, name: c.name, parts, fact: parts.reduce((n, v) => n + v, 0), plan: mine.reduce((n, x) => n + planOf(x), 0) };
	};
	const groups = $derived.by(() => {
		const out: (Line & { items: Line[]; quiet: number })[] = [];
		const add = (g: { id: number; name: string }, list: Category[]) => {
			const all = list.map(lineOf).filter((l) => l.fact || l.plan);
			if (!all.length) return;
			const items = all.filter((l) => l.fact).sort((a, b) => b.fact - a.fact);
			const parts = ids.map((_, i) => items.reduce((n, l) => n + l.parts[i], 0));
			out.push({ id: g.id, name: g.name, parts, fact: parts.reduce((n, v) => n + v, 0), plan: all.reduce((n, l) => n + l.plan, 0), items, quiet: all.length - items.length });
		};
		for (const g of categories.filter((c) => c.isGroup)) add(g, categories.filter((c) => !c.isGroup && c.parentId === g.id));
		add({ id: 0, name: t('sum.loose') }, categories.filter((c) => !c.isGroup && c.parentId === null));
		return out.sort((a, b) => b.fact - a.fact || b.plan - a.plan);
	});
	const total = $derived(groups.reduce((n, g) => n + g.fact, 0));
	const plan = $derived(groups.reduce((n, g) => n + g.plan, 0));
	const byPerson = $derived(ids.map((_, i) => groups.reduce((n, g) => n + g.parts[i], 0)));
	/** a share of the month in whole percents; a small one is «<1», not a misleading 0 */
	const pct = (v: number) => {
		const p = total > 0 ? (v / total) * 100 : 0;
		return v > 0 && p < 1 ? '<1' : String(Math.round(p));
	};
	/** the largest group's sum is the bars' full width: the eye compares the groups, not each with the whole */
	const top = $derived(Math.max(1, ...groups.map((g) => g.fact)));

	let open = $state<number[]>([]);
	const toggle = (id: number) => (open = open.includes(id) ? open.filter((x) => x !== id) : [...open, id]);
	const allOpen = $derived(groups.length > 0 && groups.every((g) => open.includes(g.id)));
</script>

{#snippet bar(parts: number[], of: number)}
	<span class="bar" aria-hidden="true">
		{#each parts as v, i (i)}{#if v > 0}<span class="seg" style:width="{(v / of) * 100}%" style:--c={people[i].tint}></span>{/if}{/each}
	</span>
{/snippet}

{#snippet against(l: Line)}
	{#if l.plan}
		{@const left = l.plan - l.fact}
		<span class="vs" class:over={left < 0}>
			<span class="track" aria-hidden="true"><span class="fill" style:width="{Math.min(100, (l.fact / l.plan) * 100)}%"></span></span>
			{t('sum.ofPlan')} <Money value={l.plan} cents="none" /> · {#if left < 0}{t('sum.over')} <Money value={-left} cents="none" />{:else}{t('sum.left')} <Money value={left} cents="none" />{/if}
		</span>
	{/if}
{/snippet}

<section class="card sumv" aria-label={t('sum.view')}>
	<header class="sh">
		<div>
			<h2>{t('sum.spentIn')} <HelpIcon topic="frame.summary" /></h2>
			<p class="who">{monthName(month)} · {people.length === 1 ? people[0].name : t('view.all')}</p>
		</div>
		{#if groups.length}<button class="fold" onclick={() => (open = allOpen ? [] : groups.map((g) => g.id))}>{#if allOpen}<ChevronsDownUp size={16} /> {t('fold.close')}{:else}<ChevronsUpDown size={16} /> {t('fold.open')}{/if}</button>{/if}
	</header>

	{#if anyParts}
		<div class="mode" role="radiogroup" aria-label={t('part.shown')}>
			<button role="radio" aria-checked={mode === 'paid'} class:on={mode === 'paid'} onclick={() => (mode = 'paid')}>{t('part.paid')}</button>
			<button role="radio" aria-checked={mode === 'whom'} class:on={mode === 'whom'} onclick={() => (mode = 'whom')}>{t('part.whom')}</button>
		</div>
	{/if}

	<dl class="kpis">
		<div><dt>{t('sum.spent')}</dt><dd><Money value={total} /></dd></div>
		<div><dt>{t('frame.plan')}</dt><dd><Money value={plan} /></dd></div>
		<div class:over={total > plan}><dt>{total > plan ? t('sum.overAll') : t('sum.leftAll')}</dt><dd><Money value={Math.abs(plan - total)} /></dd></div>
	</dl>

	{#if people.length > 1}
		<ul class="legend">
			{#each people as p, i (p.id)}<li><span class="dot" style:--c={p.tint}></span>{p.name} <b><Money value={byPerson[i]} /></b> <small class="num">{pct(byPerson[i])}%</small></li>{/each}
		</ul>
	{/if}

	{#if !groups.length}
		<p class="muted">{t('sum.empty')}</p>
	{:else}
		<div class="cols" aria-hidden="true"><span>{t('frame.cat')}</span><span class="n">{t('sum.spent')}</span><span class="n">%</span></div>
		<ul class="tree">
			{#each groups as g (g.id)}
				{@const isOpen = open.includes(g.id)}
				<li class="grp">
					<button class="row g" aria-expanded={isOpen} onclick={() => toggle(g.id)}>
						<span class="name"><ChevronDown size={16} class={isOpen ? 'chev open' : 'chev'} /><bdi class="bidi">{g.name}</bdi></span>
						<span class="n amt"><Money value={g.fact} /></span>
						<span class="n pct num">{pct(g.fact)}</span>
						{@render bar(g.parts, top)}
					</button>
					{#if isOpen}
						<ul class="items">
							{#each g.items as l (l.id)}
								<li class="row c">
									<span class="name"><bdi class="bidi">{l.name}</bdi>{#if onRecords && hasRecords?.(l.id)}<button class="rec" aria-label="{t('exp.count')}: {l.name}" title={t('exp.count')} onclick={() => onRecords(l.id)}><ReceiptText size={14} /></button>{/if}</span>
									<span class="n amt">{#if onRecords && l.fact}<button class="sumbtn" aria-label="{t('rec.of')}: {l.name}" title={t('rec.of')} onclick={() => onRecords(l.id)}><Money value={l.fact} /></button>{:else}<Money value={l.fact} />{/if}</span>
									<span class="n pct num">{pct(l.fact)}</span>
									<span class="sub">
										{#if people.length > 1 && l.parts.filter((v) => v > 0).length > 1}
											<span class="split">{#each people as p, i (p.id)}{#if l.parts[i]}<span><span class="dot" style:--c={p.tint}></span><Money value={l.parts[i]} cents="none" /></span>{/if}{/each}</span>
										{/if}
										{@render against(l)}
									</span>
								</li>
							{/each}
							{#if g.quiet}<li class="quiet">{t('sum.quiet')}: {g.quiet}</li>{/if}
							{#if onRecords && g.fact && g.id > 0}<li class="allrec"><button class="sumbtn" onclick={() => onRecords(g.id)}><ReceiptText size={14} /> {t('rec.group')}</button></li>{/if}
						</ul>
					{/if}
				</li>
			{/each}
		</ul>
	{/if}

	{#if outside.length}
		<h3 class="outh">{t('part.outside')}</h3>
		<ul class="outl">
			{#each outside as o, i (i)}
				<li class="row c">
					<span class="name"><bdi class="bidi">{o.other}</bdi><small class="muted">{` · ${catName(o.categoryId)}`}</small></span>
					<span class="n amt"><Money value={o.amount} /></span>
					<span class="n pct">{#if o.returned}<span class="ret">{t('part.returned')}</span>{:else}<span class="wait">{t('part.waiting')}</span>{/if}</span>
				</li>
			{/each}
		</ul>
	{/if}
</section>

<style>
	.sumv {
		max-width: 720px;
		box-sizing: border-box;
		padding: 14px 16px;
		border-radius: var(--r);
		background: var(--surface);
	}
	.sh {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 10px;
	}
	h2 {
		display: flex;
		align-items: center;
		gap: 8px;
		margin: 0;
		font-size: 20px;
	}
	.who {
		margin: 2px 0 0;
		color: var(--muted);
		font-size: 14px;
	}
	.fold {
		flex: none;
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-height: 34px;
		padding: 0 12px;
		border: 1px solid var(--line);
		border-radius: 999px;
		background: none;
		font-size: 13px;
		cursor: pointer;
	}
	.kpis {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 8px;
		margin: 14px 0 0;
	}
	.kpis div {
		padding: 8px 10px;
		border-radius: 10px;
		background: var(--bg);
	}
	.kpis dt {
		color: var(--muted);
		font-size: 12px;
	}
	.kpis dd {
		margin: 2px 0 0;
		font-size: 18px;
		font-weight: 700;
	}
	.kpis .over dd {
		color: var(--down);
	}
	.legend {
		display: flex;
		flex-wrap: wrap;
		gap: 6px 18px;
		margin: 12px 0 0;
		padding: 0;
		list-style: none;
		font-size: 14px;
	}
	.legend li {
		display: inline-flex;
		align-items: center;
		gap: 6px;
	}
	.legend small {
		color: var(--muted);
	}
	.dot {
		width: 10px;
		height: 10px;
		border-radius: 50%;
		background: var(--c);
	}
	/*
	 * One grid for the heads and every row: the name takes the room, the sum and the share keep columns of their own
	 * at the end edge, so the figures stand under each other whatever the language and the length of the names.
	 */
	.cols,
	.row {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 8.6em 3.4em;
		align-items: center;
		column-gap: 10px;
	}
	.cols {
		margin-top: 16px;
		padding: 0 4px 4px;
		border-bottom: 1px solid var(--line);
		color: var(--muted);
		font-size: 12px;
		font-weight: 600;
	}
	/*
	 * Figures keep their right edge in both languages: they are written left to right, and a column of them lines up on
	 * the decimal point only when their units stand under each other.
	 */
	.n {
		justify-self: stretch;
		text-align: right;
	}
	.tree,
	.items {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.grp {
		border-bottom: 1px solid var(--line);
	}
	.row.g {
		width: 100%;
		min-height: 48px;
		padding: 8px 4px 10px;
		border: none;
		background: none;
		color: inherit;
		font: inherit;
		text-align: start;
		cursor: pointer;
	}
	.row.g .name {
		font-weight: 700;
	}
	.row.g .amt {
		font-weight: 700;
	}
	.name {
		display: flex;
		align-items: center;
		gap: 6px;
		min-width: 0;
	}
	/* a name is read whole: it wraps rather than being cut */
	.name bdi {
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.name :global(.chev) {
		flex: none;
		color: var(--muted);
		transform: rotate(-90deg);
		transition: transform 0.15s;
	}
	:global([dir='rtl']) .name :global(.chev) {
		transform: rotate(90deg);
	}
	.name :global(.chev.open) {
		transform: none;
	}
	.pct {
		color: var(--muted);
		font-size: 13px;
	}
	/* a group's sum as a bar under its row: the largest group is the full width; each person's part in their colour */
	.bar {
		grid-column: 1 / -1;
		display: flex;
		gap: 2px;
		height: 6px;
		margin-top: 6px;
		margin-inline-start: 22px;
	}
	.seg {
		height: 100%;
		border-radius: 3px;
		background: var(--c);
	}
	.items {
		padding-bottom: 8px;
	}
	.row.c {
		padding: 7px 4px;
		padding-inline-start: 26px;
		border-top: 1px solid color-mix(in srgb, var(--line) 55%, transparent);
	}
	.row.c .amt {
		font-weight: 600;
	}
	.sub {
		grid-column: 1 / -1;
		display: grid;
		gap: 4px;
		margin-top: 4px;
	}
	.split {
		display: flex;
		flex-wrap: wrap;
		gap: 2px 12px;
		color: var(--muted);
		font-size: 12px;
	}
	.split > span {
		display: inline-flex;
		align-items: center;
		gap: 4px;
	}
	.split .dot {
		width: 8px;
		height: 8px;
	}
	.vs {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 4px;
		color: var(--muted);
		font-size: 12px;
	}
	.vs.over {
		color: var(--down);
	}
	.track {
		flex: none;
		width: 64px;
		height: 4px;
		margin-inline-end: 4px;
		border-radius: 2px;
		background: var(--surface-2);
		overflow: hidden;
	}
	.fill {
		display: block;
		height: 100%;
		border-radius: 2px;
		background: var(--muted);
	}
	.over .fill {
		background: var(--down);
	}
	.rec {
		flex: none;
		display: inline-grid;
		place-items: center;
		width: 28px;
		height: 28px;
		padding: 0;
		border: none;
		border-radius: 8px;
		background: none;
		color: var(--muted);
		cursor: pointer;
	}
	.mode {
		display: inline-flex;
		gap: 2px;
		margin-top: 12px;
		padding: 2px;
		border-radius: 10px;
		background: var(--surface-2);
	}
	.mode button {
		min-height: 34px;
		padding: 0 14px;
		border: none;
		border-radius: 8px;
		background: none;
		color: var(--muted);
		font-size: 14px;
		cursor: pointer;
	}
	.mode button.on {
		background: var(--surface);
		color: var(--text);
		font-weight: 700;
		box-shadow: 0 0 0 1px var(--line);
	}
	.outh {
		margin: 18px 0 4px;
		color: var(--muted);
		font-size: 13px;
	}
	.outl {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.outl .row.c {
		padding-inline-start: 4px;
	}
	.ret {
		color: var(--up);
		font-size: 12px;
	}
	.wait {
		color: var(--down);
		font-size: 12px;
	}
	.quiet,
	.muted {
		color: var(--muted);
		font-size: 13px;
	}
	.quiet {
		padding: 6px 4px;
		padding-inline-start: 26px;
	}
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
	.allrec {
		padding: 6px 0 2px;
		font-size: 13px;
		color: var(--muted);
	}
	.allrec .sumbtn {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		margin: 0;
	}
</style>
