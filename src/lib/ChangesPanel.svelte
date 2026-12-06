<script lang="ts">
	import HelpIcon from './help/HelpIcon.svelte';
	import Money from './Money.svelte';
	import ProposalLine from './ProposalLine.svelte';
	import type { Category } from './frame.js';
	import type { Changes } from './proposals.js';
	import { i18n, monthName, t } from './i18n.svelte.js';
	import { api } from './ui.svelte.js';

	/**
	 * «Что изменилось с прошлого месяца» (6.12.2026, the spec, stage 3): while a month is planned, the month before it
	 * is remembered in one folded panel — its conclusions, the proposals taken and what became of them, the categories
	 * off their plan, the monthly payments that appeared and stopped. Nothing to do here: it is a memory, not a form.
	 */
	interface Props {
		month: string;
		categories: Category[];
		/** the latest conclusions written before this month */
		note: { month: string; note: string } | null;
	}
	let { month, categories, note }: Props = $props();

	let ch = $state<Changes | null>(null);
	const low = (m: string) => monthName(m).toLocaleLowerCase(i18n.locale);
	$effect(() => {
		const m = month;
		ch = null;
		api(`/api/close?m=${m}&changes`)
			.then((r: Changes) => m === month && (ch = r))
			.catch(() => {});
	});
	const any = $derived(!!ch && (ch.taken.length + ch.over.length + ch.saved.length + ch.fresh.length + ch.stopped.length > 0));
	const parts = $derived(
		ch
			? [
					note ? t('month.prevNote').toLowerCase() : '',
					ch.taken.length ? `${t('chg.taken')}: ${ch.taken.length}` : '',
					ch.over.length ? `${t('month.over').toLowerCase()}: ${ch.over.length}` : '',
					ch.fresh.length + ch.stopped.length ? `${t('chg.monthly')}: ${ch.fresh.length + ch.stopped.length}` : ''
				].filter(Boolean)
			: []
	);
</script>

{#if note || any}
	<details class="changes">
		<summary>
			<span>{t('chg.title')}{#if ch && parts.length}<small>{parts.join(' · ')}</small>{/if}</span>
			<HelpIcon topic="month.changes" size={15} />
		</summary>
		{#if note}<blockquote><small>{t('month.prevNote')} {monthName(note.month)}</small>{note.note}</blockquote>{/if}
		{#if ch}
			{#if ch.taken.length}
				<h5>{t('chg.taken')} · {low(ch.month)}</h5>
				<ul>
					{#each ch.taken as p (`${p.kind}|${p.key}`)}
						<ProposalLine {p} {categories} next={month}><span class="fate {p.fate}">{t(`chg.fate.${p.fate}`)}</span></ProposalLine>
					{/each}
				</ul>
			{/if}
			{#if ch.over.length}
				<h5>{t('month.over')} · {low(ch.month)}</h5>
				<ul>{#each ch.over as r (r.id)}<li class="row"><span>{r.name}</span><b class="down"><Money value={r.fact - r.plan} sign cents="none" /></b></li>{/each}</ul>
			{/if}
			{#if ch.saved.length}
				<h5>{t('month.saved')}</h5>
				<ul>{#each ch.saved as r (r.id)}<li class="row"><span>{r.name}</span><b class="up"><Money value={r.plan - r.fact} cents="none" /></b></li>{/each}</ul>
			{/if}
			{#if ch.fresh.length || ch.stopped.length}
				<h5>{t('chg.monthly')}</h5>
				<ul>
					{#each [...ch.fresh, ...ch.stopped] as p (`${p.kind}|${p.key}`)}<ProposalLine {p} {categories} next={month} />{/each}
				</ul>
			{/if}
		{/if}
	</details>
{/if}

<style>
	.changes {
		margin-top: 10px;
		padding: 8px 12px;
		border-radius: 10px;
		background: var(--bg);
	}
	summary {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		min-height: 32px;
		font-weight: 600;
		cursor: pointer;
	}
	summary small {
		display: block;
		font-weight: 400;
		color: var(--muted);
	}
	blockquote {
		margin: 8px 0 0;
		white-space: pre-wrap;
	}
	blockquote small {
		display: block;
		color: var(--muted);
	}
	h5 {
		margin: 12px 0 2px;
		font-size: 13px;
		color: var(--muted);
	}
	ul {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.row {
		display: flex;
		justify-content: space-between;
		gap: 10px;
		padding: 6px 0;
		border-top: 1px solid var(--line);
	}
	.down {
		color: var(--down);
	}
	.up {
		color: var(--up);
	}
	.fate {
		padding: 1px 8px;
		border-radius: 999px;
		background: var(--surface-2);
		font-size: 12px;
		color: var(--muted);
	}
	.fate.kept,
	.fate.done {
		color: var(--up);
	}
</style>
