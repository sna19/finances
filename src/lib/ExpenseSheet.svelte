<script lang="ts">
	import { sheetsOpen } from './Sheet.svelte';
	import { untrack } from 'svelte';
	import Banknote from '@lucide/svelte/icons/banknote';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import Split from '@lucide/svelte/icons/split';
	import CalendarClock from '@lucide/svelte/icons/calendar-clock';
	import { splitPayments } from './installments.js';
	import Plus from '@lucide/svelte/icons/plus';
	import X from '@lucide/svelte/icons/x';
	import Money from './Money.svelte';
	import CategoryPick from './CategoryPick.svelte';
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

	const value = $derived(evalAmount(amount));

	/**
	 * The parts paid for someone else (6.12.2026, the owner: a tax paid whole by one, with the other's and a third
	 * person's money in it): folded until asked for — most records are nobody else's
	 */
	interface PartDraft {
		who: number | 'other';
		name: string;
		expr: string;
		returned: boolean;
	}
	let parts = $state<PartDraft[]>((from.entry.parts ?? []).map((p) => ({ who: p.forPersonId ?? 'other', name: p.other ?? '', expr: String(p.amount / 100), returned: p.returned })));
	let partsOpen = $state(!!from.entry.parts?.length);
	const others = $derived(people.filter((p) => p.id !== personId));
	const newPart = (): PartDraft => ({ who: others[0]?.id ?? 'other', name: '', expr: '', returned: false });
	const partSum = $derived(parts.reduce((n, p) => n + (evalAmount(p.expr) ?? 0), 0));
	/**
	 * A purchase in parts (6.12.2026, the owner: «расход, оплаченный тремя частями… чтобы я знал будущие расходы и сколько
	 * осталось»): the sum is the purchase's, this month gets its first payment, the rest wait in their months. Only for
	 * a new record; folded until asked for.
	 */
	let splitOpen = $state(false);
	let nPay = $state(3);
	const PAYS = [2, 3, 6, 12];
	const pays = $derived(splitOpen && value ? splitPayments(value, nPay) : []);
	/** what this record is: the purchase, or its first payment */
	const own = $derived(pays.length ? pays[0] : (value ?? 0));
	function openParts() {
		partsOpen = true;
		if (!parts.length) parts.push(newPart());
	}

	async function save(more: boolean) {
		if (busy) return;
		if (value === null || value === 0) return (problem = t('exp.need.amount')), amountEl.focus();
		if (categoryId === null) return (problem = t('exp.need.category'));
		const given = parts.filter((p) => p.expr.trim());
		if (given.some((p) => !evalAmount(p.expr) || (p.who === 'other' && !p.name.trim()) || p.who === personId)) return (problem = t('part.check'));
		if (splitOpen && (!Number.isInteger(nPay) || nPay < 2 || nPay > 60)) return (problem = t('deal.payments'));
		if (partSum > own) return (problem = t('part.many'));
		busy = true;
		const body = given.map((p) => ({ forPersonId: p.who === 'other' ? null : p.who, other: p.who === 'other' ? p.name.trim() : null, amount: evalAmount(p.expr), returned: p.returned }));
		problem = await onSave({ ...(editing ? { id: from.entry.id } : {}), amountExpr: amount, categoryId, personId, date, note, cash, ...(editing || body.length ? { parts: body } : {}), ...(splitOpen && !editing ? { installments: nPay } : {}) });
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
		parts = [];
		partsOpen = false;
		splitOpen = false;
		amountEl.focus();
	}
	const focus = (node: HTMLInputElement) => {
		if (!editing) node.focus();
	};
</script>

<svelte:window onkeydown={(e) => e.key === 'Escape' && !sheetsOpen() && onClose()} />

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
	<CategoryPick {categories} value={categoryId} quick={recent} onPick={(id) => (categoryId = id)} />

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

	{#if !editing}
		{#if !splitOpen}
			<button type="button" class="partbtn" onclick={() => (splitOpen = true)}><CalendarClock size={16} /> {t('deal.split')}</button>
		{:else}
			<fieldset class="parts">
				<legend><CalendarClock size={15} /> {t('deal.split')} <HelpIcon topic="future.deals" size={15} /><button type="button" class="px" aria-label={t('part.remove')} title={t('part.remove')} onclick={() => (splitOpen = false)}><X size={16} /></button></legend>
				<p class="hint">{t('deal.splitHint')}</p>
				<div class="prow npay">
					<span>{t('deal.payments')}</span>
					{#each PAYS as k (k)}<button type="button" class="chip" class:on={nPay === k} aria-pressed={nPay === k} onclick={() => (nPay = k)}>{k}</button>{/each}
					<input class="num" type="number" min="2" max="60" aria-label={t('deal.payments')} bind:value={nPay} />
				</div>
				{#if pays.length > 1}<p class="hint split">{t('deal.preview')}: <b><Money value={pays[0]} /></b> · {t('deal.rest')} {pays.length - 1} × <Money value={pays[1]} /></p>{/if}
			</fieldset>
		{/if}
	{/if}

	{#if !partsOpen}
		<button type="button" class="partbtn" onclick={openParts}><Split size={16} /> {t('part.title')}</button>
	{:else}
		<fieldset class="parts">
			<legend><Split size={15} /> {t('part.title')} <HelpIcon topic="journal.parts" size={15} /></legend>
			<p class="hint">{t('part.hint')}</p>
			{#each parts as p, i (i)}
				<div class="prow">
					<select bind:value={p.who} aria-label={t('part.for')}>
						{#each others as o (o.id)}<option value={o.id}>{o.name}</option>{/each}
						<option value="other">{t('part.someone')}</option>
					</select>
					<input class="num pamt" inputmode="decimal" autocomplete="off" placeholder="0" aria-label="{t('exp.amount')}: {t('part.title')}" class:bad={!!p.expr && evalAmount(p.expr) === null} bind:value={p.expr} />
					<button type="button" class="px" aria-label={t('part.remove')} title={t('part.remove')} onclick={() => (parts.splice(i, 1), !parts.length && (partsOpen = false))}><X size={16} /></button>
					{#if p.who === 'other'}<input class="pname" dir="auto" maxlength="60" autocomplete="off" placeholder={t('part.otherName')} aria-label={t('part.otherName')} bind:value={p.name} />{/if}
					<label class="pret"><input type="checkbox" bind:checked={p.returned} /> {p.who === 'other' ? t('part.returned') : t('part.paidIn')}</label>
				</div>
			{/each}
			<div class="pfoot">
				<button type="button" class="padd" onclick={() => parts.push(newPart())}><Plus size={14} /> {t('part.add')}</button>
				{#if value}<span class:bad-t={partSum > own}>{t('part.own')}: <Money value={own - partSum} /></span>{/if}
			</div>
		</fieldset>
	{/if}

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
	input:not([type='checkbox']) {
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
	.partbtn,
	.padd {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		justify-self: start;
		min-height: 36px;
		padding: 0 12px;
		border: 1px dashed var(--line);
		border-radius: 999px;
		background: none;
		color: var(--muted);
		font-size: 14px;
		cursor: pointer;
	}
	.parts {
		display: grid;
		gap: 8px;
		margin: 0;
		padding: 10px 12px 12px;
		border: 1px solid var(--line);
		border-radius: 12px;
	}
	.parts legend {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		padding: 0 4px;
		font-size: 14px;
		font-weight: 600;
	}
	.hint {
		margin: 0;
		color: var(--muted);
		font-size: 13px;
	}
	.partbtn {
		align-self: flex-start;
	}
	/* the number of payments: the usual ones a tap, any other typed */
	.prow.npay {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		font-size: 14px;
	}
	.npay .chip {
		min-width: 40px;
		min-height: 34px;
		border: 1px solid var(--line);
		border-radius: 999px;
		background: none;
		color: var(--text);
		font: inherit;
		cursor: pointer;
	}
	.npay .chip.on {
		border-color: var(--text);
		background: var(--text);
		color: var(--bg);
		font-weight: 600;
	}
	.npay input {
		width: 4.5em;
		min-height: 34px;
	}
	.hint.split {
		margin: 6px 0 0;
		color: var(--text);
	}
	.prow {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 7.5em 36px;
		align-items: center;
		gap: 6px;
	}
	.prow select {
		box-sizing: border-box;
		min-width: 0;
		min-height: 42px;
		padding: 0 8px;
		border: 1px solid var(--line);
		border-radius: 10px;
		background: var(--bg);
		color: inherit;
		font-size: 16px;
	}
	.prow .pamt {
		text-align: right;
		font-weight: 600;
	}
	.prow .pname {
		grid-column: 1 / 2;
	}
	.prow .pret {
		display: flex;
		align-items: center;
		gap: 6px;
		grid-column: 2 / -1;
		font-size: 14px;
	}
	.px {
		display: inline-grid;
		place-items: center;
		width: 36px;
		height: 36px;
		padding: 0;
		border: none;
		border-radius: 8px;
		background: none;
		color: var(--muted);
		cursor: pointer;
	}
	.pfoot {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		font-size: 14px;
		color: var(--muted);
	}
	.bad-t {
		color: var(--down);
	}
</style>
