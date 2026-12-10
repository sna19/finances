<script lang="ts">
	import Ellipsis from '@lucide/svelte/icons/ellipsis';
	import type { Row } from './balance.js';
	import { fmt, isSum } from './money.js';
	import { i18n, t } from './i18n.svelte.js';

	/**
	 * One line of the balance, edited in place as a spreadsheet's row: what, how much, the running total. The amount
	 * takes a sum («330+300»): the field shows its value, and the typed sum again when it is entered.
	 */
	interface Props {
		row: Row;
		/** the name of the person on the other end of a transfer */
		other?: string;
		onEdit: (patch: { label?: string; expr?: string }) => Promise<string | null>;
		onMore: () => void;
	}
	let { row, other = '', onEdit, onMore }: Props = $props();
	const l = $derived(row.line);
	let focused = $state(false);
	let draft = $state('');
	let error = $state<string | null>(null);

	async function commitAmount() {
		focused = false;
		if (draft.trim() === (l.expr ?? '')) return (error = null);
		error = await onEdit({ expr: draft });
	}
	function key(e: KeyboardEvent) {
		if (e.key !== 'Enter') return;
		e.preventDefault();
		// Enter goes down the column, as in the spreadsheet
		const all = [...document.querySelectorAll<HTMLInputElement>('input.amt:not([readonly])')];
		const next = all[all.indexOf(e.currentTarget as HTMLInputElement) + 1];
		if (next) next.focus();
		else (e.currentTarget as HTMLInputElement).blur();
	}
</script>

<li class="row" class:mirror={row.mirror} class:transfer={!row.mirror && l.transferTo !== null}>
	{#if row.mirror}
		<span class="label ro">{l.label || '—'} <small>{t('line.from')} {other}</small></span>
		<span class="amt ro num up">{fmt(row.value, i18n.locale, { sign: true })}</span>
	{:else}
		<span class="lwrap">
			<input class="label" dir="auto" value={l.label} placeholder={t('line.label')} aria-label={t('line.label')} onchange={(e) => onEdit({ label: e.currentTarget.value })} />
			{#if l.transferTo !== null}<small class="tag">{t('line.to')} {other}</small>{/if}
			{#if l.covers}<small class="tag">{t('line.covers')}</small>{/if}
		</span>
		<input
			class="amt num"
			class:bad={!!error}
			inputmode="text"
			autocomplete="off"
			placeholder="0"
			aria-label="{t('line.amount')}: {l.label}"
			title={error ?? (isSum(l.expr) ? l.expr : undefined)}
			value={focused ? draft : fmt(l.amount, i18n.locale)}
			onfocus={(e) => {
				draft = l.expr ?? '';
				focused = true;
				// at once, not a moment later: a later select would swallow the first typed digits
				e.currentTarget.value = draft;
				e.currentTarget.select();
			}}
			oninput={(e) => (draft = e.currentTarget.value)}
			onblur={commitAmount}
			onkeydown={key}
		/>
	{/if}
	<span class="run num" class:down={row.running < 0}>{fmt(row.running, i18n.locale)}</span>
	{#if row.mirror}<span class="more"></span>{:else}<button class="more" aria-label="{t('line.more')}: {l.label}" onclick={onMore}><Ellipsis size={16} /></button>{/if}
	{#if error}<p class="err" role="alert">{error}</p>{/if}
	{#if !row.mirror && isSum(l.expr) && !focused}<p class="sum num">= {l.expr}</p>{/if}
</li>

<style>
	.row {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 7.2em 5.6em 28px;
		align-items: center;
		gap: 4px;
		padding: 2px 0;
	}
	.lwrap {
		display: flex;
		align-items: center;
		gap: 6px;
		min-width: 0;
	}
	input {
		box-sizing: border-box;
		width: 100%;
		min-width: 0;
		min-height: 36px;
		padding: 0 8px;
		border: 1px solid transparent;
		border-radius: 8px;
		background: none;
	}
	input:hover {
		border-color: var(--line);
	}
	input:focus {
		outline: none;
		border-color: var(--text);
		background: var(--bg);
	}
	.amt {
		text-align: right;
		font-weight: 600;
	}
	.amt.bad {
		border-color: var(--down);
	}
	.ro {
		padding: 0 8px;
		min-height: 36px;
		display: flex;
		align-items: center;
		gap: 6px;
		min-width: 0;
	}
	.amt.ro {
		justify-content: flex-end;
	}
	small,
	.tag {
		flex: none;
		color: var(--muted);
		font-size: 12px;
		white-space: nowrap;
	}
	.tag {
		padding: 1px 6px;
		border: 1px dashed var(--line);
		border-radius: 999px;
	}
	.mirror .label,
	.transfer :global(input.label) {
		font-style: italic;
	}
	.run {
		text-align: right;
		font-size: 12px;
		color: var(--muted);
	}
	.more {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 28px;
		height: 32px;
		padding: 0;
		border: none;
		background: none;
		color: var(--muted);
		cursor: pointer;
	}
	/* a phone: the running total goes under the amount, the name gets the width */
	@media (max-width: 520px) {
		.row {
			grid-template-columns: minmax(0, 1fr) 6.6em 28px;
		}
		.run {
			grid-column: 2;
			grid-row: 2;
			margin-top: -6px;
			padding-inline-end: 8px;
			font-size: 11px;
		}
		.more {
			grid-row: 1;
			grid-column: 3;
		}
		.sum {
			padding-inline-end: 36px !important;
		}
	}
	.err,
	.sum {
		grid-column: 1 / -1;
		margin: 0 8px 2px;
		font-size: 12px;
	}
	.err {
		color: var(--down);
	}
	.sum {
		color: var(--muted);
		text-align: right;
		padding-inline-end: calc(5.6em + 36px);
		overflow: hidden;
		text-overflow: ellipsis;
	}
</style>
