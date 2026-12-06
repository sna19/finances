<script lang="ts">
	import Sheet from './Sheet.svelte';
	import MarkFlag from './MarkFlag.svelte';
	import { expenseMark } from './diary.js';
	import Money from './Money.svelte';
	import HelpIcon from './help/HelpIcon.svelte';
	import Banknote from '@lucide/svelte/icons/banknote';
	import FileSpreadsheet from '@lucide/svelte/icons/file-spreadsheet';
	import Landmark from '@lucide/svelte/icons/landmark';
	import Pencil from '@lucide/svelte/icons/pencil';
	import ListFilter from '@lucide/svelte/icons/list-filter';
	import type { Category, Cell } from './frame.js';
	import type { Expense } from './month.js';
	import { count, i18n, t } from './i18n.svelte.js';
	import { isSum } from './money.js';

	/**
	 * What a category's sum is made of (the owner 6.12.2026: «я нигде не могу понять, из чего состоит сумма категории,
	 * как она наполнилась… нажимаешь — и снизу открывается список расходов и суммы»): the records of the journal,
	 * day by day, and what was typed into the cell by hand beside them; for a group — category by category. A record
	 * opens for editing; the whole list — in the month's journal.
	 */
	interface Props {
		title: string;
		sub?: string;
		/** the categories it is about: one, or a group's */
		catIds: number[];
		personIds: number[];
		categories: Category[];
		cells: Cell[];
		expenses: Expense[];
		people: { id: number; name: string; tint: string }[];
		locked: boolean;
		onEdit: (e: Expense) => void;
		onJournal?: () => void;
		onClose: () => void;
		/** the mark «to deal with» of the category or the group itself */
		mark?: { subjects: string[]; label: string };
	}
	let { title, sub, catIds, personIds, categories, cells, expenses, people, locked, onEdit, onJournal, onClose, mark }: Props = $props();

	const name = (id: number) => categories.find((c) => c.id === id)?.name ?? '';
	const who = (id: number) => people.find((p) => p.id === id);
	const many = $derived(personIds.length > 1);
	const blocks = $derived(
		catIds
			.map((id) => {
				const recs = expenses.filter((e) => e.categoryId === id && personIds.includes(e.personId)).sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
				// typed into the cell beside its records: the cell's fact less them, person by person
				const hand = personIds
					.map((pid) => {
						const c = cells.find((x) => x.categoryId === id && x.personId === pid);
						const mine = recs.filter((e) => e.personId === pid).reduce((n, e) => n + e.amount, 0);
						const fact = c?.fact ?? mine;
						return { pid, amount: fact - mine, expr: recs.some((e) => e.personId === pid) ? null : (c?.factExpr ?? null) };
					})
					.filter((h) => h.amount !== 0);
				const total = recs.reduce((n, e) => n + e.amount, 0) + hand.reduce((n, h) => n + h.amount, 0);
				return { id, recs, hand, total };
			})
			.filter((b) => b.recs.length || b.hand.length)
			.sort((a, b) => b.total - a.total)
	);
	const total = $derived(blocks.reduce((n, b) => n + b.total, 0));
	const nRecs = $derived(blocks.reduce((n, b) => n + b.recs.length, 0));
	const dm = (d: string) => `${d.slice(8)}.${d.slice(5, 7)}`;
	const partsOf = (e: Expense) =>
		(e.parts ?? []).map((x) => `${x.forPersonId !== null ? (who(x.forPersonId)?.name ?? '') : x.other} ${(x.amount / 100).toLocaleString(i18n.locale, { minimumFractionDigits: 2 })}${x.returned ? ` · ${x.forPersonId !== null ? t('part.paidIn') : t('part.returned')}` : ''}`).join(', ');
</script>

<Sheet {title} sub={sub ? `${sub} · ${count(nRecs, 'rec.n')}` : count(nRecs, 'rec.n')} {onClose}>
	<p class="total"><Money value={total} /> <HelpIcon topic="frame.records" size={16} />{#if mark}<span class="whole"><MarkFlag {...mark} size={18} /></span>{/if}</p>
	{#if !blocks.length}<p class="muted">{t('rec.none')}</p>{/if}
	{#each blocks as b (b.id)}
		{#if catIds.length > 1}<h3><bdi class="bidi">{name(b.id)}</bdi><Money value={b.total} /></h3>{/if}
		<ul>
			{#each b.recs as e (e.id)}
				{@const p = who(e.personId)}
				<li>
					<button class="row" disabled={locked} onclick={() => onEdit(e)} aria-label="{e.note ?? name(e.categoryId)}: {e.amount / 100}">
						<span class="d num">{dm(e.date)}</span>
						{#if many}<span class="dot" style:--c={p?.tint} title={p?.name}></span>{/if}
						<span class="what">
							<bdi class="bidi">{e.note || name(e.categoryId)}</bdi>
							{#if e.card || e.parts?.length}<small>{[e.card ? `••${e.card}${e.cardName && !e.cardName.includes(e.card) ? ` ${e.cardName}` : ''}` : '', e.parts?.length ? `${t('part.title')}: ${partsOf(e)}` : ''].filter(Boolean).join(' · ')}</small>{/if}
						</span>
						{#if e.cash}<Banknote size={15} aria-label={t('exp.cash')} />{/if}
						{#if e.source === 'statement'}<FileSpreadsheet size={15} aria-label={t('stm.title')} />{/if}
						{#if e.source === 'bank'}<Landmark size={15} aria-label={t('close.step.bank')} />{/if}
						<span class="a"><Money value={e.amount} /></span>
						{#if !locked}<Pencil size={14} class="pen" />{/if}
					</button>
					<MarkFlag {...expenseMark(e, categories, people)} />
				</li>
			{/each}
			{#each b.hand as h (h.pid)}
				{@const p = who(h.pid)}
				<li class="hand">
					<span class="d"></span>
					{#if many}<span class="dot" style:--c={p?.tint} title={p?.name}></span>{/if}
					<span class="what">{t('rec.hand')}{#if h.expr && isSum(h.expr)}<small class="num">= {h.expr}</small>{/if}</span>
					<span class="a"><Money value={h.amount} /></span>
				</li>
			{/each}
		</ul>
	{/each}
	{#snippet actions()}
		{#if onJournal && nRecs}<button onclick={onJournal}><ListFilter size={16} /> {t('rec.journal')}</button>{/if}
		<button class="primary" onclick={onClose}>{t('close')}</button>
	{/snippet}
</Sheet>

<style>
	.total {
		display: flex;
		align-items: center;
		gap: 8px;
		margin: 0 0 6px;
		font-size: 24px;
		font-weight: 700;
	}
	h3 {
		display: flex;
		justify-content: space-between;
		gap: 10px;
		margin: 14px 0 4px;
		padding-bottom: 4px;
		border-bottom: 1px solid var(--line);
		font-size: 15px;
	}
	ul {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	li:not(.hand) {
		display: flex;
		align-items: center;
		gap: 2px;
	}
	.whole {
		margin-inline-start: auto;
	}
	li + li {
		border-top: 1px solid var(--line);
	}
	.row,
	.hand {
		display: flex;
		align-items: center;
		gap: 8px;
		width: 100%;
		min-height: 46px;
		padding: 4px 2px;
		border: none;
		background: none;
		color: var(--text);
		font: inherit;
		text-align: start;
	}
	.row {
		cursor: pointer;
	}
	.row:disabled {
		cursor: default;
	}
	.row:active:not(:disabled) {
		background: var(--surface-2);
	}
	.d {
		flex: none;
		width: 3.2em;
		font-size: 13px;
		color: var(--muted);
	}
	.dot {
		flex: none;
		width: 8px;
		height: 8px;
		border-radius: 50%;
		background: var(--c);
	}
	.what {
		display: flex;
		flex-direction: column;
		flex: 1;
		min-width: 0;
	}
	.what bdi {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.what small {
		color: var(--muted);
		font-size: 12px;
		overflow-wrap: anywhere;
	}
	.hand .what {
		color: var(--muted);
		font-style: italic;
	}
	.a {
		flex: none;
		text-align: right;
		direction: ltr;
		font-weight: 600;
	}
	.row :global(svg) {
		flex: none;
		color: var(--muted);
	}
	.muted {
		color: var(--muted);
	}
</style>
