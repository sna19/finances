<script lang="ts">
	import { untrack } from 'svelte';
	import CategoryPick from '../CategoryPick.svelte';
	import Sheet from '../Sheet.svelte';
	import HelpIcon from '../help/HelpIcon.svelte';
	import Money from '../Money.svelte';
	import Split from '@lucide/svelte/icons/split';
	import type { Category } from '../frame.js';
	import type { Row } from '../statements.js';
	import { count, i18n, t } from '../i18n.svelte.js';
	import { day } from './view.js';

	/**
	 * The answer about a merchant, or about one line of it (the spec, «Решение по магазину»): its category — the
	 * hint and the latest used stand as buttons; «always» makes it a rule for the months to come, «only this time»
	 * keeps it to these lines; «ask always» — the merchant is two-sided; and the owner's own words about it.
	 */
	interface Props {
		/** the lines it is about: all of a merchant's, or one */
		rows: Row[];
		categories: Category[];
		recent: number[];
		/** one line taken alone: «only this line» is the default */
		single: boolean;
		onSave: (b: { categoryId: number; always: boolean; ask: boolean; note: string }) => Promise<string | null>;
		/** none for a line already written: it is mapped again, not skipped */
		onSkip?: () => Promise<string | null>;
		/** the lines are of different kinds (a bit transfer to one, to another): each is answered alone, now and in the months to come */
		onSplit?: () => Promise<string | null>;
		onClose: () => void;
	}
	let { rows, categories, recent, single, onSave, onSkip, onSplit, onClose }: Props = $props();
	const written = untrack(() => rows[0].where === 'written');

	const first = untrack(() => rows[0]);
	let categoryId = $state<number | null>(untrack(() => (single ? first.categoryId : null) ?? first.hint));
	let always = $state(untrack(() => !single && !first.ask));
	let ask = $state(untrack(() => first.ask));
	let note = $state(untrack(() => first.ruleNote ?? ''));
	let problem = $state<string | null>(null);
	let busy = $state(false);

	const sum = $derived(rows.reduce((n, r) => n + (r.amount ?? 0), 0));
	const sub = $derived(
		[single ? day(first.date, i18n.locale) : count(rows.length, 'stm.ops'), first.card ? `••${first.card}` : '', first.branch ? `${t('stm.issuer')}: ${first.branch}` : ''].filter(Boolean).join(' · ')
	);

	async function save() {
		if (categoryId === null) return (problem = t('exp.need.category'));
		busy = true;
		problem = await onSave({ categoryId, always: always && !ask, ask, note });
		busy = false;
		if (!problem) onClose();
	}
	async function split() {
		if (!onSplit) return;
		busy = true;
		problem = await onSplit();
		busy = false;
		if (!problem) onClose();
	}
	async function skip() {
		if (!onSkip) return;
		busy = true;
		problem = await onSkip();
		busy = false;
		if (!problem) onClose();
	}
</script>

<Sheet title={first.merchant} {sub} {onClose}>
	<p class="sum"><Money value={sum} />{#if first.note}<span> · {first.note}</span>{/if}</p>
	{#if !single && rows.length > 1}
		<ul class="lines">
			{#each rows.slice(0, 6) as r (r.id)}<li><span class="num">{day(r.date, i18n.locale)}</span>{#if r.note}<span class="rnote">{r.note}</span>{/if}<Money value={r.amount ?? 0} /></li>{/each}
			{#if rows.length > 6}<li class="more">+{rows.length - 6}</li>{/if}
		</ul>
		{#if onSplit}
			<button type="button" class="split" disabled={busy} onclick={split}><Split size={16} /> <span>{t('stm.split')}<small>{t('stm.split.hint')}</small></span></button>
		{/if}
	{/if}

	{#if written}<p class="was">{t('stm.remap.hint')}</p>{/if}
	<span class="lbl">{t('frame.cat')} <HelpIcon topic="statements.decide" size={15} /></span>
	<CategoryPick {categories} value={categoryId} quick={[first.hint, ...recent]} onPick={(id) => (categoryId = id)} />

	<div class="seg" role="radiogroup" aria-label={t('stm.scope')}>
		<button type="button" role="radio" aria-checked={always && !ask} class:on={always && !ask} disabled={ask} onclick={() => (always = true)}>{t('stm.always')}</button>
		<button type="button" role="radio" aria-checked={!always || ask} class:on={!always || ask} onclick={() => (always = false)}>{single ? t('stm.onlyThis') : t('stm.onlyNow')}</button>
	</div>
	<label class="check"><input type="checkbox" bind:checked={ask} /> <span>{t('stm.ask')}<small>{t('stm.ask.hint')}</small></span></label>

	<label><span class="lbl">{t('stm.note')}</span><textarea rows="2" maxlength="300" placeholder={t('stm.note.ph')} bind:value={note}></textarea></label>

	{#if problem}<p class="error" role="alert">{problem}</p>{/if}

	{#snippet actions()}
		<button class="primary" disabled={busy} onclick={save}>{t('save')}</button>
		{#if onSkip}<button disabled={busy} onclick={skip}>{t('stm.skip')}</button>{/if}
	{/snippet}
</Sheet>

<style>
	.was {
		margin: 6px 0 0;
		padding: 8px 10px;
		border-radius: 10px;
		background: var(--surface-2);
		font-size: 13px;
		color: var(--muted);
	}
	.sum {
		margin: 0;
		font-size: 22px;
		font-weight: 700;
	}
	.sum span {
		font-size: 14px;
		font-weight: 400;
		color: var(--muted);
	}
	.lines {
		display: grid;
		gap: 2px;
		margin: 0;
		padding: 0;
		list-style: none;
		font-size: 14px;
		color: var(--muted);
	}
	.lines li {
		display: flex;
		justify-content: space-between;
		gap: 10px;
	}
	.rnote {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.split {
		display: flex;
		align-items: flex-start;
		gap: 8px;
		padding: 8px 10px;
		border: 1px dashed var(--line);
		border-radius: 10px;
		background: none;
		color: inherit;
		font: inherit;
		text-align: start;
		cursor: pointer;
	}
	.split small {
		display: block;
		color: var(--muted);
		font-size: 13px;
	}
	.lbl {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		font-size: 13px;
		color: var(--muted);
	}
	label {
		display: grid;
		gap: 4px;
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
		min-height: 40px;
		border: none;
		border-radius: 8px;
		background: none;
		color: inherit;
		cursor: pointer;
	}
	.seg button.on {
		background: var(--surface);
		font-weight: 700;
		box-shadow: 0 0 0 1px var(--line);
	}
	.seg button:disabled {
		opacity: 0.5;
	}
	.check {
		display: flex;
		align-items: flex-start;
		gap: 8px;
	}
	.check input {
		margin-top: 3px;
	}
	.check small {
		display: block;
		color: var(--muted);
		font-size: 13px;
	}
	textarea {
		box-sizing: border-box;
		width: 100%;
		padding: 8px 10px;
		border: 1px solid var(--line);
		border-radius: 10px;
		background: var(--bg);
		color: inherit;
		font: inherit;
		font-size: 16px;
	}
	.error {
		margin: 0;
		color: var(--down);
		font-size: 14px;
	}
</style>
