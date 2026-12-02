<script lang="ts">
	import { untrack } from 'svelte';
	import Banknote from '@lucide/svelte/icons/banknote';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import HelpIcon from './help/HelpIcon.svelte';
	import type { Category } from './frame.js';
	import { evalAmount, fmt } from './money.js';
	import type { Expense } from './month.js';
	import { i18n, t } from './i18n.svelte.js';

	/**
	 * An expense written when it happens (owner 2.12.2026: «в процессе месяца — расходы наличными, изменения с
	 * запланированного»): the sum first, then its category in one tap — the ones used lately stand as buttons —
	 * who paid, the day, a word about it. «Записать и ещё» keeps the sheet for the next one.
	 */
	interface Props {
		/** the record changed, or a new one with what is known of it (the category it was opened from) */
		entry: Partial<Expense>;
		categories: Category[];
		people: { id: number; name: string; tint: string }[];
		/** the categories written to lately, the latest first */
		recent: number[];
		/** the day a new record gets: today, or the month's first day when another month is shown */
		day: string;
		onSave: (body: Record<string, unknown>) => Promise<string | null>;
		onDelete: (id: number) => Promise<unknown>;
		onClose: () => void;
	}
	let { entry, categories, people, recent, day, onSave, onDelete, onClose }: Props = $props();

	const stored = (k: string) => {
		try {
			return localStorage.getItem(k);
		} catch {
			return null;
		}
	};
	// the sheet is made anew for every record: what it starts from is read once
	const from = untrack(() => ({ entry, day, first: (people.find((p) => String(p.id) === stored('finances-exp-person')) ?? people[0])?.id }));
	const editing = from.entry.id !== undefined;
	let amount = $state(from.entry.amountExpr ?? (from.entry.amount ? String(from.entry.amount / 100) : ''));
	let categoryId = $state<number | null>(from.entry.categoryId ?? null);
	let personId = $state<number>(from.entry.personId ?? from.first);
	let date = $state(from.entry.date ?? from.day);
	let note = $state(from.entry.note ?? '');
	let cash = $state(from.entry.cash ?? stored('finances-exp-cash') === '1');
	let problem = $state<string | null>(null);
	let saved = $state(0);
	let busy = $state(false);
	let amountEl: HTMLInputElement;

	const live = $derived(categories.filter((c) => !c.archived || c.id === categoryId));
	const groups = $derived(live.filter((c) => c.isGroup).map((g) => ({ g, items: live.filter((c) => !c.isGroup && c.parentId === g.id) })).filter((x) => x.items.length));
	const loose = $derived(live.filter((c) => !c.isGroup && c.parentId === null));
	const quick = $derived(recent.map((id) => live.find((c) => c.id === id && !c.isGroup)).filter((c): c is Category => !!c).slice(0, 6));
	const value = $derived(evalAmount(amount));

	async function save(more: boolean) {
		if (busy) return;
		if (value === null || value === 0) return (problem = t('exp.need.amount')), amountEl.focus();
		if (categoryId === null) return (problem = t('exp.need.category'));
		busy = true;
		problem = await onSave({ ...(editing ? { id: from.entry.id } : {}), amountExpr: amount, categoryId, personId, date, note, cash });
		busy = false;
		if (problem) return;
		try {
			localStorage.setItem('finances-exp-person', String(personId));
			localStorage.setItem('finances-exp-cash', cash ? '1' : '0');
		} catch {
			/* ignore */
		}
		if (!more) return onClose();
		saved = value;
		amount = '';
		note = '';
		amountEl.focus();
	}
	const focus = (node: HTMLInputElement) => {
		if (!editing) node.focus();
	};
</script>

<svelte:window onkeydown={(e) => e.key === 'Escape' && onClose()} />

<div class="backdrop" role="presentation" onclick={onClose}></div>
<form class="sheet" aria-label={t('exp.title')} onsubmit={(e) => (e.preventDefault(), save(false))}>
	<header>
		<b>{editing ? t('exp.edit') : t('exp.title')} <HelpIcon topic="journal.expense" size={16} /></b>
		<button type="button" class="link" onclick={onClose}>{t('cancel')}</button>
	</header>

	<label class="amount">
		<span class="lbl">{t('exp.amount')}</span>
		<input bind:this={amountEl} use:focus class="num" class:bad={!!amount && value === null} inputmode="decimal" autocomplete="off" placeholder="0" bind:value={amount} />
	</label>

	<span class="lbl">{t('frame.cat')}</span>
	{#if quick.length}
		<div class="quick">
			{#each quick as c (c.id)}<button type="button" class:on={categoryId === c.id} aria-pressed={categoryId === c.id} onclick={() => (categoryId = c.id)}>{c.name}</button>{/each}
		</div>
	{/if}
	<select aria-label={t('frame.cat')} bind:value={categoryId}>
		<option value={null} disabled>{t('exp.pick')}</option>
		{#each loose as c (c.id)}<option value={c.id}>{c.name}</option>{/each}
		{#each groups as x (x.g.id)}
			<optgroup label={x.g.name}>
				{#each x.items as c (c.id)}<option value={c.id}>{c.name}</option>{/each}
			</optgroup>
		{/each}
	</select>

	{#if people.length > 1}
		<span class="lbl">{t('exp.who')}</span>
		<div class="seg" role="radiogroup" aria-label={t('exp.who')}>
			{#each people as p (p.id)}
				<button type="button" role="radio" aria-checked={personId === p.id} class:on={personId === p.id} style:--c={p.tint} onclick={() => (personId = p.id)}><span class="dot"></span>{p.name}</button>
			{/each}
		</div>
	{/if}

	<div class="two">
		<label><span class="lbl">{t('exp.date')}</span><input type="date" bind:value={date} /></label>
		<label class="cash"><input type="checkbox" bind:checked={cash} /> <Banknote size={16} /> {t('exp.cash')}</label>
	</div>

	<label><span class="lbl">{t('exp.note')}</span><input maxlength="300" autocomplete="off" placeholder={t('exp.note.ph')} bind:value={note} /></label>

	{#if problem}<p class="error" role="alert">{problem}</p>{/if}
	{#if saved && !problem}<p class="ok" role="status">{t('exp.saved')}: <span class="num">{fmt(saved, i18n.locale)}</span></p>{/if}

	<div class="actions">
		<button class="primary" disabled={busy}>{editing ? t('done') : t('exp.save')}</button>
		{#if editing}
			<button type="button" class="del" onclick={async () => (await onDelete(from.entry.id!), onClose())}><Trash2 size={15} /> {t('cat.remove')}</button>
		{:else}
			<button type="button" class="again" disabled={busy} onclick={() => save(true)}>{t('exp.more')}</button>
		{/if}
	</div>
</form>

<style>
	.backdrop {
		position: fixed;
		inset: 0;
		z-index: 30;
		background: rgb(0 0 0 / 0.35);
	}
	.sheet {
		position: fixed;
		inset-inline: 0;
		bottom: 0;
		z-index: 31;
		box-sizing: border-box;
		max-width: 520px;
		max-height: 92dvh;
		margin: 0 auto;
		display: flex;
		flex-direction: column;
		gap: 8px;
		padding: 10px 16px calc(env(safe-area-inset-bottom) + 16px);
		border-radius: 16px 16px 0 0;
		background: var(--surface);
		box-shadow: 0 -10px 30px rgb(0 0 0 / 0.2);
		overflow-y: auto;
	}
	header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		min-height: 40px;
	}
	header b {
		display: inline-flex;
		align-items: center;
		gap: 6px;
	}
	.link {
		border: none;
		background: none;
		font-weight: 600;
		cursor: pointer;
	}
	.lbl {
		display: block;
		font-size: 13px;
		color: var(--muted);
	}
	label {
		display: grid;
		gap: 4px;
	}
	input:not([type='checkbox']),
	select {
		box-sizing: border-box;
		width: 100%;
		min-height: 42px;
		padding: 0 10px;
		border: 1px solid var(--line);
		border-radius: 10px;
		background: var(--bg);
		color: inherit;
		font-size: 16px;
	}
	.amount input {
		min-height: 56px;
		font-size: 28px;
		font-weight: 700;
		text-align: center;
	}
	.bad {
		border-color: var(--down) !important;
	}
	.quick {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
	}
	.quick button {
		min-height: 34px;
		padding: 0 12px;
		border: 1px solid var(--line);
		border-radius: 999px;
		background: var(--bg);
		font-size: 14px;
		cursor: pointer;
	}
	.quick button.on {
		border-color: var(--text);
		background: var(--text);
		color: var(--bg);
		font-weight: 600;
	}
	.seg {
		display: grid;
		grid-auto-flow: column;
		grid-auto-columns: 1fr;
		gap: 2px;
		padding: 2px;
		border-radius: 10px;
		background: var(--surface-2);
	}
	.seg button {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 6px;
		min-height: 40px;
		border: none;
		border-radius: 8px;
		background: none;
		cursor: pointer;
	}
	.seg button.on {
		background: var(--surface);
		font-weight: 700;
		box-shadow: 0 0 0 1px var(--line);
	}
	.dot {
		flex: none;
		width: 10px;
		height: 10px;
		border-radius: 50%;
		background: var(--c);
	}
	.two {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		align-items: end;
		gap: 12px;
	}
	.cash {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-height: 42px;
		white-space: nowrap;
	}
	.error,
	.ok {
		margin: 0;
		font-size: 14px;
	}
	.error {
		color: var(--down);
	}
	.ok {
		color: var(--up);
	}
	.actions {
		display: flex;
		gap: 8px;
		margin-top: 4px;
	}
	.actions button {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 6px;
		min-height: 46px;
		padding: 0 16px;
		border: 1px solid var(--line);
		border-radius: 12px;
		background: none;
		font-size: 15px;
		cursor: pointer;
	}
	.actions .primary {
		flex: 1;
		border: none;
		background: var(--accent);
		color: var(--accent-text);
		font-weight: 700;
	}
	.actions .del {
		color: var(--down);
	}
	.actions button:disabled {
		opacity: 0.5;
	}
</style>
