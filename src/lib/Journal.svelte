<script lang="ts">
	import Banknote from '@lucide/svelte/icons/banknote';
	import Plus from '@lucide/svelte/icons/plus';
	import X from '@lucide/svelte/icons/x';
	import Ellipsis from '@lucide/svelte/icons/ellipsis';
	import FileSpreadsheet from '@lucide/svelte/icons/file-spreadsheet';
	import BookOpen from '@lucide/svelte/icons/book-open';
	import Landmark from '@lucide/svelte/icons/landmark';
	import Pencil from '@lucide/svelte/icons/pencil';
	import ListChecks from '@lucide/svelte/icons/list-checks';
	import Split from '@lucide/svelte/icons/split';
	import BulkBar from './BulkBar.svelte';
	import MarkFlag from './MarkFlag.svelte';
	import { expenseMark } from './diary.js';
	import HelpIcon from './help/HelpIcon.svelte';
	import { foldable } from './fold.js';
	import Money from './Money.svelte';
	import type { Category } from './frame.js';
	import type { Expense } from './month.js';
	import { i18n, t } from './i18n.svelte.js';

	/**
	 * The month's journal: the expenses written as they happened, the latest day first. A record is opened by a
	 * tap; a category's button in the table narrows the list to that category. The owner (6.12.2026): «фильтровать/
	 * группировать по кредиткам, категориям, по адресату… посмотреть к чему привязана и сменить это» — the records
	 * stand by day, or gathered by category, by card or by who paid, each group with its count and sum; several
	 * records picked at once move to another category with the same bar as the statements and the rules.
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
		/** the categories used lately: the bar's buttons */
		recent?: number[];
		/** the records picked moved to a category */
		onMove?: (ids: number[], categoryId: number) => Promise<boolean>;
	}
	let { expenses, categories, people, only, locked, onOnly, onEdit, onAdd, recent = [], onMove }: Props = $props();
	let all = $state(false);
	type By = 'day' | 'cat' | 'card' | 'who' | 'whom';
	const BY_KEY = 'finances-journal-by';
	let by = $state<By>((typeof localStorage !== 'undefined' && (localStorage.getItem(BY_KEY) as By)) || 'day');
	const setBy = (v: By) => {
		by = v;
		try {
			localStorage.setItem(BY_KEY, v);
		} catch {
			/* a private window keeps nothing */
		}
	};
	let choosing = $state(false);
	let picked = $state<number[]>([]);
	let moving = $state(false);
	const toggle = (id: number) => (picked = picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id]);
	async function move(categoryId: number) {
		if (!onMove || !picked.length) return;
		moving = true;
		if (await onMove(picked, categoryId)) {
			picked = [];
			choosing = false;
		}
		moving = false;
	}
	const groupOf = (id: number) => {
		const c = categories.find((x) => x.id === id);
		return c?.parentId != null ? (categories.find((g) => g.id === c.parentId)?.name ?? '') : '';
	};
	/** where a record came from, as its card group says: the card, the bank's standing orders, cash, typed */
	const cardKey = (e: Expense) => (e.card ? `card:${e.card}` : e.source === 'bank' ? 'bank' : e.cash ? 'cash' : 'hand');
	const cardName = (e: Expense) => (e.card ? (e.cardName?.includes(e.card) ? e.cardName : `${e.cardName ? `${e.cardName} ` : ''}••${e.card}`) : e.source === 'bank' ? t('close.step.bank') : e.cash ? t('exp.cash') : t('journal.byHand'));
	/**
	 * Every part «за кого» of the month in one place (the owner 6.12.2026: «каким образом я могу централизованно увидеть
	 * все изменённые „за кого“»): the records with parts, by direction — who paid for whom, the parts put in or paid
	 * back apart; a group's sum is its parts', not the records' whole.
	 */
	const anyParts = $derived(expenses.some((e) => e.parts?.length));
	const personName = (id: number | null) => people.find((x) => x.id === id)?.name ?? '';
	const partsLine = (e: Expense) =>
		(e.parts ?? []).map((x) => `${t('part.for')} ${x.forPersonId !== null ? personName(x.forPersonId) : x.other}: ${(x.amount / 100).toLocaleString(i18n.locale)}${x.returned ? ` · ${x.forPersonId !== null ? t('part.paidIn') : t('part.returned')}` : ''}`).join(' · ');
	const whomGroups = $derived.by(() => {
		const m = new Map<string, { key: string; name: string; sub: string; tint?: string; rows: Expense[]; sum: number; done: boolean }>();
		for (const e of list)
			for (const x of e.parts ?? []) {
				const to = x.forPersonId !== null ? personName(x.forPersonId) : (x.other ?? '');
				const key = `${e.personId}>${x.forPersonId ?? `o:${x.other}`}${x.returned ? '+' : ''}`;
				const g = m.get(key) ?? { key, name: `${personName(e.personId)} ${i18n.lang === 'he' ? '←' : '→'} ${to}`, sub: x.returned ? (x.forPersonId !== null ? t('part.paidIn') : t('part.returned')) : '', tint: people.find((q) => q.id === e.personId)?.tint, rows: [], sum: 0, done: x.returned };
				if (!g.rows.includes(e)) g.rows.push(e);
				g.sum += x.amount;
				m.set(key, g);
			}
		// what is still owed first, the biggest first
		return [...m.values()].sort((a, b) => Number(a.done) - Number(b.done) || b.sum - a.sum);
	});
	const groups = $derived.by(() => {
		if (mode === 'day') return [];
		if (mode === 'whom') return whomGroups;
		const m = new Map<string, { key: string; name: string; sub: string; tint?: string; rows: Expense[]; sum: number }>();
		for (const e of list) {
			const key = mode === 'cat' ? `c${e.categoryId}` : mode === 'card' ? cardKey(e) : `p${e.personId}`;
			const p = people.find((x) => x.id === e.personId);
			const g = m.get(key) ?? { key, name: mode === 'cat' ? name(e.categoryId) : mode === 'card' ? cardName(e) : (p?.name ?? ''), sub: mode === 'cat' ? groupOf(e.categoryId) : '', tint: mode === 'who' || mode === 'card' ? p?.tint : undefined, rows: [], sum: 0 };
			g.rows.push(e);
			g.sum += e.amount;
			m.set(key, g);
		}
		return [...m.values()].sort((a, b) => b.sum - a.sum);
	});
	const groupPicked = (rows: Expense[]) => rows.every((e) => picked.includes(e.id));
	const pickGroup = (rows: Expense[]) => {
		const ids = rows.map((e) => e.id);
		picked = groupPicked(rows) ? picked.filter((x) => !ids.includes(x)) : [...new Set([...picked, ...ids])];
	};
	const manyPeople = $derived(new Set(expenses.map((e) => e.personId)).size > 1);
	/** «who paid» means nothing while one person's records are shown */
	const mode = $derived<By>((by === 'who' && !manyPeople) || (by === 'whom' && !anyParts) ? 'day' : by);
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

{#snippet rec(e: Expense)}
	{@const p = people.find((x) => x.id === e.personId)}
	<li class="erow">
		{#if choosing}<input class="chk" type="checkbox" checked={picked.includes(e.id)} aria-label="{name(e.categoryId)}: {e.amount / 100}" onchange={() => toggle(e.id)} />{/if}
		<button class="row" disabled={locked} onclick={() => (choosing ? toggle(e.id) : onEdit(e))} aria-label="{name(e.categoryId)}: {e.amount / 100}">
			<span class="dot" style:--c={p?.tint} title={p?.name}></span>
			<span class="what"><span class="cat">{name(e.categoryId)}{#if mode !== 'day'}<small class="day">{` · ${e.date.slice(8)}.${e.date.slice(5, 7)}`}</small>{/if}</span>{#if e.note || (e.card && mode !== 'card')}<span class="memo">{[e.card && mode !== 'card' ? `••${e.card}` : '', e.note ?? ''].filter(Boolean).join(' · ')}</span>{/if}{#if mode === 'whom' && e.parts?.length}<span class="memo parts">{partsLine(e)}</span>{/if}</span>
			{#if e.cash}<span class="cash" title={t('exp.cash')}><Banknote size={15} /></span>{/if}
			{#if e.parts?.length}<span class="cash" title="{t('part.title')}: {e.parts.map((x) => `${x.forPersonId !== null ? (people.find((q) => q.id === x.forPersonId)?.name ?? '') : x.other} ${(x.amount / 100).toLocaleString(i18n.locale)}`).join(', ')}"><Split size={15} aria-label={t('part.title')} /></span>{/if}
			{#if e.source === 'statement'}<span class="cash" title={t('stm.title')}><FileSpreadsheet size={15} aria-label={t('stm.title')} /></span>{/if}
			{#if e.source === 'bank'}<span class="cash" title={t('close.step.bank')}><Landmark size={15} aria-label={t('close.step.bank')} /></span>{/if}
			<span class="sum"><Money value={e.amount} /></span>
		</button>
		<!-- owner 6.12.2026: «помечать расходы, которые обязательно должны быть обработаны — одним нажатием» -->
		<MarkFlag {...expenseMark(e, categories, people)} size={17} />
		<button class="dots" aria-label="{t('future.more')}: {name(e.categoryId)}" title={t('future.more')} aria-expanded={menu === e.id} onclick={() => (menu = menu === e.id ? null : e.id)}><Ellipsis size={18} /></button>
		{#if menu === e.id}
			<div class="emenu">
				{#if !locked}<button onclick={() => ((menu = null), onEdit(e))}><Pencil size={16} /> {t('goal.edit')}</button>{/if}
				{#if e.source === 'statement' && e.note}<a href="/rules?q={encodeURIComponent(e.note.split(' · ')[0])}"><BookOpen size={16} /> {t('rules.open')}</a>{/if}
			</div>
		{/if}
	</li>
{/snippet}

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
	{#if list.length > 1}
		<div class="tools">
			<div class="seg" role="radiogroup" aria-label={t('journal.by')}>
				<button role="radio" aria-checked={mode === 'day'} class:on={mode === 'day'} onclick={() => setBy('day')}>{t('journal.by.day')}</button>
				<button role="radio" aria-checked={mode === 'cat'} class:on={mode === 'cat'} onclick={() => setBy('cat')}>{t('journal.by.cat')}</button>
				<button role="radio" aria-checked={mode === 'card'} class:on={mode === 'card'} onclick={() => setBy('card')}>{t('journal.by.card')}</button>
				{#if manyPeople}<button role="radio" aria-checked={mode === 'who'} class:on={mode === 'who'} onclick={() => setBy('who')}>{t('journal.by.who')}</button>{/if}
				{#if anyParts}<button role="radio" aria-checked={mode === 'whom'} class:on={mode === 'whom'} onclick={() => setBy('whom')}>{t('part.whom')}</button>{/if}
			</div>
			{#if onMove && !locked}
				<button class="pickbtn" class:on={choosing} aria-pressed={choosing} aria-label={t('cat.pick')} title={t('cat.pick')} onclick={() => ((choosing = !choosing), (picked = []))}><ListChecks size={18} /></button>
			{/if}
		</div>
	{/if}
	{#if choosing && picked.length}
		<BulkBar n={picked.length} {categories} quick={recent} label={t('stm.bulk.to')} disabled={moving} onPick={move} onClear={() => (picked = [])} />
	{/if}
	{#if mode === 'day'}
		{#each days as d (d.date)}
			<h3>{dayName(d.date)}</h3>
			<ul>
				{#each d.rows as e (e.id)}{@render rec(e)}{/each}
			</ul>
		{/each}
	{:else}
		{#each groups as g (g.key)}
			<details class="grp" open={mode === 'whom'}>
				<summary>
					{#if choosing}<input type="checkbox" checked={groupPicked(g.rows)} aria-label="{t('rules.pickAll')}: {g.name}" onclick={(ev) => ev.stopPropagation()} onchange={() => pickGroup(g.rows)} />{/if}
					{#if g.tint}<span class="dot" style:--c={g.tint}></span>{/if}
					<span class="gname"><bdi>{g.name}</bdi>{#if g.sub}<small>{` · ${g.sub}`}</small>{/if} <small>{g.rows.length}</small></span>
					<b class="sum"><Money value={g.sum} /></b>
				</summary>
				<ul>
					{#each g.rows as e (e.id)}{@render rec(e)}{/each}
				</ul>
			</details>
		{/each}
	{/if}
	<footer>
		{#if mode === 'day' && list.length > 8}<button class="more" onclick={() => (all = !all)}>{all ? t('journal.less') : `${t('journal.all')} · ${list.length}`}</button>{/if}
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
	.memo.parts {
		color: var(--text);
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
	.tools {
		display: flex;
		align-items: center;
		gap: 8px;
		margin-top: 10px;
	}
	.seg {
		flex: 1;
		display: flex;
		gap: 2px;
		max-width: 420px;
		padding: 2px;
		border-radius: 10px;
		background: var(--surface-2);
	}
	.seg button {
		flex: 1 1 auto;
		min-width: 0;
		min-height: 34px;
		padding: 0 6px;
		border: none;
		border-radius: 8px;
		background: none;
		color: var(--muted);
		font-size: 13px;
		cursor: pointer;
	}
	.seg button.on {
		background: var(--surface);
		color: inherit;
		font-weight: 700;
		box-shadow: 0 0 0 1px var(--line);
	}
	.pickbtn {
		flex: none;
		display: inline-grid;
		place-items: center;
		width: 38px;
		height: 38px;
		border: 1px solid var(--line);
		border-radius: 10px;
		background: none;
		color: inherit;
		cursor: pointer;
	}
	.pickbtn.on {
		border-color: var(--text);
		background: var(--text);
		color: var(--bg);
	}
	.grp {
		border-top: 1px solid var(--line);
	}
	.grp:first-of-type {
		margin-top: 8px;
	}
	.grp summary {
		display: flex;
		align-items: center;
		gap: 8px;
		min-height: 44px;
		cursor: pointer;
	}
	.gname {
		flex: 1;
		min-width: 0;
		font-weight: 600;
		overflow-wrap: anywhere;
	}
	.gname small,
	.day {
		font-weight: 400;
		color: var(--muted);
		font-size: 13px;
	}
	.grp ul {
		padding-inline-start: 12px;
		padding-bottom: 6px;
	}
	.chk {
		flex: none;
		width: 18px;
		height: 18px;
		margin-inline-end: 8px;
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
