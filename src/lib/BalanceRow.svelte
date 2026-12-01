<script lang="ts">
	import Ellipsis from '@lucide/svelte/icons/ellipsis';
	import type { Row } from './balance.js';
	import Money from './Money.svelte';
	import MoneyInput from './MoneyInput.svelte';
	import Comment from './Comment.svelte';
	import { t } from './i18n.svelte.js';

	/**
	 * A line of the balance in the calmer layouts (1.12.2026): what and how much — two columns that line up down
	 * the block. The running total is a third column only when asked for; a transfer carries a small tag.
	 */
	interface Props {
		row: Row;
		other?: string;
		running?: boolean;
		onEdit: (patch: { label?: string; expr?: string; note?: string }) => Promise<string | null>;
		onMore: () => void;
	}
	let { row, other = '', running = false, onEdit, onMore }: Props = $props();
	const l = $derived(row.line);
</script>

<li class="row" class:running class:mirror={row.mirror}>
	{#if row.mirror}
		<span class="label ro"><span class="txt">{l.label || '—'}</span><small class="tag">{t('line.from')} {other}</small></span>
		<Comment text={l.note} readonly><span class="amt ro"><Money value={row.value} sign tone /></span></Comment>
	{:else}
		<span class="lwrap">
			<input class="label" value={l.label} placeholder={t('line.label')} aria-label={t('line.label')} onchange={(e) => onEdit({ label: e.currentTarget.value })} />
			{#if l.transferTo !== null}<small class="tag">{t('line.to')} {other}</small>{/if}
		</span>
		<Comment text={l.note} onSave={(note) => onEdit({ note })}><MoneyInput value={l.amount} expr={l.expr} label="{t('line.amount')}: {l.label}" col="balance" onCommit={(expr) => onEdit({ expr })} /></Comment>
	{/if}
	{#if running}<span class="run"><Money value={row.running} tone={row.running < 0} /></span>{/if}
	{#if row.mirror}<span class="more"></span>{:else}<button class="more" aria-label="{t('line.more')}: {l.label}" onclick={onMore}><Ellipsis size={16} /></button>{/if}
</li>

<style>
	.row {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 7.6em 26px;
		align-items: center;
		gap: 2px;
		min-height: 38px;
		border-bottom: 1px solid color-mix(in srgb, var(--line) 55%, transparent);
	}
	.row:last-child {
		border-bottom: none;
	}
	.row.running {
		grid-template-columns: minmax(0, 1fr) 7.6em 6.4em 26px;
	}
	.lwrap,
	.label.ro {
		display: flex;
		align-items: center;
		gap: 6px;
		min-width: 0;
	}
	input.label {
		box-sizing: border-box;
		flex: 1;
		width: 100%;
		min-width: 0;
		min-height: 36px;
		padding: 0 6px;
		border: 1px solid transparent;
		border-radius: 8px;
		background: none;
		text-overflow: ellipsis;
	}
	input.label:hover {
		border-color: var(--line);
	}
	input.label:focus {
		outline: none;
		border-color: var(--text);
		background: var(--bg);
	}
	.label.ro {
		padding: 0 7px;
	}
	.txt {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.amt.ro {
		display: flex;
		justify-content: flex-end;
		padding: 0 9px;
		direction: ltr;
		font-weight: 600;
	}
	.tag {
		flex: none;
		padding: 1px 7px;
		border-radius: 999px;
		background: var(--surface-2);
		color: var(--muted);
		font-size: 11px;
		white-space: nowrap;
	}
	.run {
		display: flex;
		justify-content: flex-end;
		padding-inline-end: 4px;
		direction: ltr;
		font-size: 12px;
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
		opacity: 0.7;
		cursor: pointer;
	}
</style>
