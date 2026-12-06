<script lang="ts">
	import Banknote from '@lucide/svelte/icons/banknote';
	import Plus from '@lucide/svelte/icons/plus';
	import X from '@lucide/svelte/icons/x';
	import Ellipsis from '@lucide/svelte/icons/ellipsis';
	import FileSpreadsheet from '@lucide/svelte/icons/file-spreadsheet';
	import BookOpen from '@lucide/svelte/icons/book-open';
	import Landmark from '@lucide/svelte/icons/landmark';
	import NotebookPen from '@lucide/svelte/icons/notebook-pen';
	import Pencil from '@lucide/svelte/icons/pencil';
	import { openDiary } from './diary.svelte.js';
	import HelpIcon from './help/HelpIcon.svelte';
	import { foldable } from './fold.js';
	import Money from './Money.svelte';
	import type { Category } from './frame.js';
	import type { Expense } from './month.js';
	import { i18n, t } from './i18n.svelte.js';

	/**
	 * The month's journal: the expenses written as they happened, the latest day first. A record is opened by a
	 * tap; a category's button in the table narrows the list to that category.
	 */
	interface Props {
		expenses: Expense[];
		categories: Category[];
		people: { id: number; name: string; tint: string }[];
		/** only this category's records */
		only: number | null;
		/** a closed month: read, not written */
		locked: boolean;
		onOnly: (id: number | null) => void;
		onEdit: (e: Expense) => void;
		onAdd: () => void;
	}
	let { expenses, categories, people, only, locked, onOnly, onEdit, onAdd }: Props = $props();
	let all = $state(false);
	/** the expense whose «⋯» is open */
	let menu = $state<number | null>(null);

	const name = (id: number) => categories.find((c) => c.id === id)?.name ?? '';
	const list = $derived(expenses.filter((e) => only === null || e.categoryId === only));
	const total = $derived(list.reduce((n, e) => n + e.amount, 0));
	const shown = $derived(all ? list : list.slice(0, 8));
	const days = $derived.by(() => {
		const out: { date: string; rows: Expense[] }[] = [];
		for (const e of shown) {
			if (out.at(-1)?.date !== e.date) out.push({ date: e.date, rows: [] });
			out.at(-1)!.rows.push(e);
		}
		return out;
	});
	const dayName = (d: string) => new Intl.DateTimeFormat(i18n.locale, { weekday: 'short', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${d}T00:00:00Z`));
</script>

<section class="card" id="journal" use:foldable={'cat:journal'}>
	<header>
		<h2>{t('journal.title')} <HelpIcon topic="journal.expense" /></h2>
		{#if list.length}<b><Money value={total} /></b>{/if}
	</header>
	{#if only !== null}
		<p class="only"><button onclick={() => onOnly(null)}>{name(only)} <X size={13} /></button></p>
	{/if}
	{#if !list.length}
		<p class="note">{only === null ? t('journal.empty') : t('journal.empty.cat')}</p>
	{/if}
	{#each days as d (d.date)}
		<h3>{dayName(d.date)}</h3>
		<ul>
			{#each d.rows as e (e.id)}
				{@const p = people.find((x) => x.id === e.personId)}
				<li class="erow">
					<button class="row" disabled={locked} onclick={() => onEdit(e)} aria-label="{name(e.categoryId)}: {e.amount / 100}">
						<span class="dot" style:--c={p?.tint} title={p?.name}></span>
						<span class="what"><span class="cat">{name(e.categoryId)}</span>{#if e.note}<span class="memo">{e.note}</span>{/if}</span>
						{#if e.cash}<span class="cash" title={t('exp.cash')}><Banknote size={15} /></span>{/if}
						{#if e.source === 'statement'}<span class="cash" title={t('stm.title')}><FileSpreadsheet size={15} aria-label={t('stm.title')} /></span>{/if}
						{#if e.source === 'bank'}<span class="cash" title={t('close.step.bank')}><Landmark size={15} aria-label={t('close.step.bank')} /></span>{/if}
						<span class="sum"><Money value={e.amount} /></span>
					</button>
					<!-- owner 5.12.2026: «расходы тоже имеют три точки с возможностью добавить в дневник с написанием комментария» -->
					<button class="dots" aria-label="{t('future.more')}: {name(e.categoryId)}" title={t('future.more')} aria-expanded={menu === e.id} onclick={() => (menu = menu === e.id ? null : e.id)}><Ellipsis size={18} /></button>
					{#if menu === e.id}
						<div class="emenu">
							<button onclick={() => ((menu = null), openDiary({ kind: 'check', subject: `expense:${e.id}`, label: `${e.note || name(e.categoryId)} · ${(e.amount / 100).toLocaleString(i18n.locale)} · ${e.date.slice(8)}.${e.date.slice(5, 7)}`, personId: e.personId }))}><NotebookPen size={16} /> {t('diary.toDiary')}</button>
							{#if !locked}<button onclick={() => ((menu = null), onEdit(e))}><Pencil size={16} /> {t('goal.edit')}</button>{/if}
							{#if e.source === 'statement' && e.note}<a href="/rules?q={encodeURIComponent(e.note.split(' · ')[0])}"><BookOpen size={16} /> {t('rules.open')}</a>{/if}
						</div>
					{/if}
				</li>
			{/each}
		</ul>
	{/each}
	<footer>
		{#if list.length > 8}<button class="more" onclick={() => (all = !all)}>{all ? t('journal.less') : `${t('journal.all')} · ${list.length}`}</button>{/if}
		{#if !locked}<button class="add" onclick={onAdd}><Plus size={15} /> {t('exp.title')}</button>{/if}
	</footer>
</section>

<style>
	.card {
		max-width: 600px;
		box-sizing: border-box;
		margin-top: 12px;
		padding: 12px 14px;
		border-radius: var(--r);
		background: var(--surface);
		scroll-margin-top: 70px;
	}
	header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
	}
	h2 {
		display: flex;
		align-items: center;
		gap: 8px;
		margin: 0;
		font-size: 18px;
	}
	h3 {
		margin: 12px 0 2px;
		font-size: 12px;
		font-weight: 600;
		color: var(--muted);
	}
	ul {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	li + li {
		border-top: 1px solid var(--line);
	}
	.row {
		display: grid;
		grid-template-columns: 10px minmax(0, 1fr) auto auto;
		align-items: center;
		gap: 10px;
		width: 100%;
		min-height: 44px;
		padding: 4px 0;
		border: none;
		background: none;
		color: inherit;
		text-align: start;
		cursor: pointer;
	}
	.row:disabled {
		cursor: default;
	}
	.dot {
		width: 10px;
		height: 10px;
		border-radius: 50%;
		background: var(--c);
	}
	.what {
		display: grid;
		min-width: 0;
	}
	.cat,
	.memo {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.memo {
		font-size: 13px;
		color: var(--muted);
	}
	.cash {
		display: inline-flex;
		color: var(--muted);
	}
	.sum {
		font-weight: 600;
	}
	.note {
		margin: 8px 0 0;
		font-size: 13px;
		color: var(--muted);
	}
	.only {
		margin: 8px 0 0;
	}
	.only button,
	footer button {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-height: 32px;
		padding: 0 12px;
		border: 1px solid var(--line);
		border-radius: 999px;
		background: none;
		font-size: 13px;
		cursor: pointer;
	}
	.only button {
		border-color: var(--text);
		background: var(--text);
		color: var(--bg);
		font-weight: 600;
	}
	footer {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		margin-top: 12px;
	}
	footer .more {
		border-color: transparent;
		color: var(--muted);
		text-decoration: underline;
	}
	/* an expense's row with its «⋯» beside it and what the «⋯» offers under it */
	.erow {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
	}
	.erow .row {
		flex: 1;
		min-width: 0;
	}
	.dots {
		flex: none;
		display: inline-grid;
		place-items: center;
		width: 36px;
		height: 36px;
		border: none;
		border-radius: 8px;
		background: none;
		color: var(--muted);
		cursor: pointer;
	}
	.emenu {
		flex-basis: 100%;
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		padding: 2px 0 10px;
	}
	.emenu button,
	.emenu a {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-height: 34px;
		padding: 0 12px;
		border: 1px solid var(--line);
		border-radius: 999px;
		background: var(--surface);
		color: inherit;
		font-size: 14px;
		text-decoration: none;
		cursor: pointer;
	}
</style>
