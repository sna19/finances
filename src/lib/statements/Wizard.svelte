<script lang="ts">
	import { untrack } from 'svelte';
	import Sheet from '../Sheet.svelte';
	import { findHead, mapHeads, signatureOf, type Mapping, type Role } from '../import/statement.js';
	import { t, type Key } from '../i18n.svelte.js';

	/**
	 * The columns' wizard (the spec, «Незнакомая подпись — мастер колонок»): a table the app does not recognise is
	 * described once — the row of its headings, and which column is the day of the purchase, the merchant, the sum
	 * charged and, when there are, the day of charge, the card, a note, the kind of the deal. The description is kept
	 * by the table's headings, and the file is read again by it.
	 */
	interface Props {
		file: string;
		sheet: string;
		sample: string[][];
		onSave: (signature: string, format: { head: number; map: Mapping }) => Promise<string | null>;
		onClose: () => void;
	}
	let { file, sheet, sample, onSave, onClose }: Props = $props();

	const ROLES: [Role, Key, boolean][] = [
		['date', 'stm.col.date', true],
		['merchant', 'stm.col.merchant', true],
		['amount', 'stm.col.amount', true],
		['charged', 'stm.col.charged', false],
		['card', 'stm.col.card', false],
		['notes', 'stm.col.notes', false],
		['kind', 'stm.col.kind', false]
	];
	// the headings the reader knows, or else the widest row of words above the first row with numbers
	const widest = (rows: string[][]) => {
		const words = (r: string[]) => r.filter((c) => c && !/^[\d\s.,/:₪$€-]+$/.test(c)).length;
		const firstData = rows.findIndex((r) => r.filter((c) => /\d/.test(c)).length >= 2);
		const top = rows.slice(0, firstData > 0 ? firstData : rows.length);
		return top.reduce((best, r, i) => (words(r) > words(top[best] ?? []) ? i : best), 0);
	};
	const guess = untrack(() => {
		const known = findHead({ name: sheet, rows: sample });
		return known >= 0 ? known : widest(sample);
	});
	let head = $state(guess);
	let map = $state<Mapping>(untrack(() => mapHeads(sample[guess] ?? [])));
	let problem = $state<string | null>(null);
	const cols = $derived((sample[head] ?? []).map((h, i) => ({ i, label: `${String.fromCharCode(65 + i)} · ${h || '—'}` })));
	const ready = $derived(ROLES.every(([r, , need]) => !need || map[r] !== undefined));

	function setHead(r: number) {
		head = r;
		map = mapHeads(sample[r] ?? []);
	}
	async function save() {
		problem = await onSave(signatureOf(sample[head] ?? []), { head, map: $state.snapshot(map) });
		if (!problem) onClose();
	}
</script>

<Sheet title={t('stm.wizard')} sub={`${file} · ${sheet}`} {onClose}>
	<p class="hint">{t('stm.wizard.hint')}</p>
	<div class="table">
		<table>
			<tbody>
				{#each sample as row, r (r)}
					<tr class:head={r === head}>
						<th><button type="button" aria-pressed={r === head} title={t('stm.wizard.head')} onclick={() => setHead(r)}>{r + 1}</button></th>
						{#each row as v, i (i)}<td>{v}</td>{/each}
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
	{#each ROLES as [role, key, need] (role)}
		<label>
			<span class="lbl">{t(key)}{need ? ' *' : ''}</span>
			<select value={map[role] ?? ''} onchange={(e) => (map = { ...map, [role]: e.currentTarget.value === '' ? undefined : Number(e.currentTarget.value) })}>
				<option value="">{t('stm.col.none')}</option>
				{#each cols as c (c.i)}<option value={c.i}>{c.label}</option>{/each}
			</select>
		</label>
	{/each}
	{#if problem}<p class="error" role="alert">{problem}</p>{/if}
	{#snippet actions()}
		<button class="primary" disabled={!ready} onclick={save}>{t('stm.wizard.save')}</button>
	{/snippet}
</Sheet>

<style>
	.hint {
		margin: 0;
		font-size: 14px;
		color: var(--muted);
	}
	.table {
		overflow: auto;
		max-height: 34dvh;
		border: 1px solid var(--line);
		border-radius: 10px;
	}
	table {
		border-collapse: collapse;
		font-size: 12px;
	}
	td,
	th {
		padding: 4px 6px;
		border-bottom: 1px solid var(--line);
		white-space: nowrap;
		max-width: 14em;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	tr.head td {
		background: var(--surface-2);
		font-weight: 700;
	}
	th button {
		min-width: 28px;
		min-height: 28px;
		border: 1px solid var(--line);
		border-radius: 8px;
		background: var(--bg);
		color: inherit;
		cursor: pointer;
	}
	tr.head th button {
		background: var(--text);
		color: var(--bg);
	}
	label {
		display: grid;
		gap: 4px;
	}
	.lbl {
		font-size: 13px;
		color: var(--muted);
	}
	select {
		min-height: 42px;
		padding: 0 10px;
		border: 1px solid var(--line);
		border-radius: 10px;
		background: var(--bg);
		color: inherit;
		font-size: 16px;
	}
	.error {
		margin: 0;
		color: var(--down);
		font-size: 14px;
	}
</style>
