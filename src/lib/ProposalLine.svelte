<script lang="ts">
	import type { Snippet } from 'svelte';
	import Money from './Money.svelte';
	import type { Category } from './frame.js';
	import { fmt } from './money.js';
	import { planChange, type Proposal } from './proposals.js';
	import { i18n, monthName, t } from './i18n.svelte.js';

	/**
	 * One proposal for the next month, as the closing offers it and as the next month remembers it (one line in both):
	 * what it is about, why, and what it does to the plan — a sum added or taken away, or the plan set. The place
	 * after it holds the answer, or what became of it.
	 */
	interface Props {
		p: Proposal;
		categories: Category[];
		/** the month the proposal is for */
		next: string;
		children?: Snippet;
	}
	let { p, categories, next, children }: Props = $props();

	const cat = $derived(categories.find((c) => c.id === p.categoryId)?.name ?? '');
	const low = (m: string) => monthName(m).toLocaleLowerCase(i18n.locale);
	const change = $derived(planChange(p));
	const why = $derived.by(() => {
		const plan = cat ? ` · ${t('prop.plan')} «${cat}»` : '';
		switch (p.kind) {
			case 'unpaid':
				return `${t('prop.unpaid')} ${low(next)}`;
			case 'fresh':
				return `${t('prop.fresh')}${plan}`;
			case 'stopped':
				return `${t('prop.stopped')}${plan}`;
			case 'changed':
				return `${t('prop.was')} ${fmt(p.from ?? 0, i18n.locale)}, ${t('prop.now')} ${fmt(p.amount, i18n.locale)}${plan}`;
			case 'ends':
				return `${t('prop.ends')}${plan}`;
			case 'trend':
				return `${p.dir === 'up' ? t('prop.trend.up') : t('prop.trend.down')} ${fmt(p.from ?? 0, i18n.locale)} · ${t('prop.trend.avg')}`;
			case 'task':
				return `${t('prop.task')} ${low(next)}`;
			default:
				return `${t('prop.own')} ${low(next)}`;
		}
	});
</script>

<li class="prop" class:off={p.status === 'no'}>
	<span class="what"><b>{p.label || '—'}</b><small>{why}</small></span>
	{#if change}
		<span class="sum">{#if 'add' in change}<Money value={change.add} sign />{:else}<span class="set">= <Money value={change.set} /></span>{/if}</span>
	{/if}
	{@render children?.()}
</li>

<style>
	.prop {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 4px 10px;
		padding: 8px 0;
		border-top: 1px solid var(--line);
	}
	.off .what b {
		color: var(--muted);
		text-decoration: line-through;
	}
	.what {
		flex: 1 1 160px;
		display: grid;
		gap: 2px;
		min-width: 0;
	}
	.what b {
		font-weight: 600;
		overflow-wrap: anywhere;
	}
	.what small {
		color: var(--muted);
		font-size: 12px;
	}
	.sum {
		white-space: nowrap;
	}
	.set {
		font-weight: 600;
	}
</style>
