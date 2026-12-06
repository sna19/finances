<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import Search from '@lucide/svelte/icons/search';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import MessageCircleQuestion from '@lucide/svelte/icons/message-circle-question';
	import HelpIcon from '#lib/help/HelpIcon.svelte';
	import Sheet from '#lib/Sheet.svelte';
	import CategoryPick from '#lib/CategoryPick.svelte';
	import { api, ui } from '#lib/ui.svelte.js';
	import { count, i18n, t } from '#lib/i18n.svelte.js';
	import { day } from '#lib/statements/view.js';
	import type { RuleRow, RulesScreen } from '#lib/server/rules.js';

	/**
	 * The rules «merchant → category» (6.12.2026, the spec «Экран „Правила“»): what the statements have taught, found
	 * by a word, changed one by one or several at once; a rule forgotten — its merchant is asked about again.
	 */
	let data = $state<RulesScreen | null>(null);
	let q = $state(page.url.searchParams.get('q') ?? '');
	/** '' — all; 'ask' — asked every time; a number — one category */
	let filter = $state<string>('');
	let picked = $state<number[]>([]);
	let editing = $state<RuleRow | null>(null);
	let problem = $state<string | null>(null);
	let busy = $state(false);

	const catName = (id: number | null) => data?.categories.find((c) => c.id === id)?.name ?? '—';
	const used = $derived([...new Set((data?.rules ?? []).map((r) => r.categoryId).filter((x): x is number => x !== null))].sort((a, b) => catName(a).localeCompare(catName(b))));
	const shown = $derived(
		(data?.rules ?? []).filter((r) => {
			if (filter === 'ask' ? !r.ask : filter !== '' && r.categoryId !== Number(filter)) return false;
			const w = q.trim().toLowerCase();
			return !w || [r.sample, r.key, r.note, catName(r.categoryId)].some((s) => s?.toLowerCase().includes(w));
		})
	);
	const allPicked = $derived(shown.length > 0 && shown.every((r) => picked.includes(r.id)));

	async function act(body: Record<string, unknown>) {
		busy = true;
		problem = null;
		try {
			data = await api('/api/rules', body);
			picked = picked.filter((id) => data!.rules.some((r) => r.id === id));
			return null;
		} catch (e) {
			return (problem = (e as Error).message);
		} finally {
			busy = false;
		}
	}
	const toggle = (id: number) => (picked = picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id]);
	const toggleAll = () => (picked = allPicked ? [] : shown.map((r) => r.id));
	async function removePicked() {
		if (confirm(`${t('rules.delete.sure')} (${picked.length})`)) await act({ action: 'delete', ids: picked });
	}

	// the sheet of one rule
	let fCat = $state<number | null>(null);
	let fAsk = $state(false);
	let fNote = $state('');
	let fCard = $state('');
	function open(r: RuleRow) {
		editing = r;
		fCat = r.categoryId;
		fAsk = r.ask;
		fNote = r.note ?? '';
		fCard = r.card ?? '';
	}
	async function save() {
		if (!editing) return;
		if (fCat === null && !fAsk) return (problem = t('exp.need.category'));
		const err = await act({ action: 'save', id: editing.id, categoryId: fCat, ask: fAsk, note: fNote, card: fCard || null });
		if (!err) editing = null;
	}
	async function remove() {
		if (!editing || !confirm(t('rules.delete.sure'))) return;
		if (!(await act({ action: 'delete', ids: [editing.id] }))) editing = null;
	}

	onMount(async () => {
		try {
			data = await api('/api/rules');
		} catch (e) {
			problem = (e as Error).message;
		}
	});
</script>

<div class="head">
	<a class="back" href="/statements?m={ui.month}" aria-label={t('stm.title')} title={t('stm.title')}><ArrowLeft size={20} class="flip" /></a>
	<h1>{t('rules.title')} <HelpIcon topic="rules.list" /></h1>
</div>
{#if problem && !editing}<p class="error" role="alert">{problem}</p>{/if}

{#if data}
	{#if !data.rules.length}
		<p class="note">{t('rules.empty')}</p>
	{:else}
		<div class="tools">
			<label class="search"><Search size={16} /><input type="search" placeholder={t('rules.search')} aria-label={t('rules.search')} bind:value={q} /></label>
			<select bind:value={filter} aria-label={t('rules.filter')}>
				<option value="">{t('rules.all')} · {data.rules.length}</option>
				<option value="ask">{t('stm.ask')}</option>
				{#each used as id (id)}<option value={String(id)}>{catName(id)}</option>{/each}
			</select>
		</div>

		{#if picked.length}
			<div class="bulk">
				<b>{t('rules.picked')}: {picked.length}</b>
				<div class="move"><CategoryPick categories={data.categories} value={null} label={t('rules.moveTo')} onPick={(id) => act({ action: 'category', ids: picked, categoryId: id })} /></div>
				<button class="icon" aria-label={t('rules.delete')} title={t('rules.delete')} disabled={busy} onclick={removePicked}><Trash2 size={18} /></button>
			</div>
		{/if}

		<section class="card">
			<label class="all"><input type="checkbox" checked={allPicked} onchange={toggleAll} /> {t('rules.pickAll')} · {shown.length}</label>
			<ul>
				{#each shown as r (r.id)}
					<li>
						<input type="checkbox" checked={picked.includes(r.id)} onchange={() => toggle(r.id)} aria-label={r.sample ?? r.key} />
						<button class="open" onclick={() => open(r)}>
							<span class="m">
								<span class="name">{r.sample ?? r.key}{#if r.ask}<MessageCircleQuestion size={14} aria-label={t('stm.ask')} />{/if}</span>
								<small>{[r.card ? `••${r.card}` : '', r.note ? `«${r.note}»` : '', r.lastSeen ? `${t('rules.lastSeen')} ${day(r.lastSeen, i18n.locale)}` : ''].filter(Boolean).join(' · ')}</small>
							</span>
							<span class="c">{r.categoryId === null ? t('stm.ask') : catName(r.categoryId)}<small>{count(r.hits, 'rules.hits')}</small></span>
						</button>
					</li>
				{:else}
					<li class="none">{t('rules.notFound')}</li>
				{/each}
			</ul>
		</section>
	{/if}
{/if}

{#if editing && data}
	<Sheet title={editing.sample ?? editing.key} sub={editing.sample && editing.sample !== editing.key ? `${t('rules.key')}: ${editing.key}` : undefined} onClose={() => ((editing = null), (problem = null))}>
		<span class="lbl">{t('frame.cat')}</span>
		<CategoryPick categories={data.categories} value={fCat} onPick={(id) => (fCat = id)} />
		<label class="chk"><input type="checkbox" bind:checked={fAsk} /> <span>{t('stm.ask')}<small>{t('stm.ask.hint')}</small></span></label>
		<label class="field"><span class="lbl">{t('rules.card')}</span><input inputmode="numeric" maxlength="4" pattern={'\\d{4}'} placeholder={t('rules.card.any')} bind:value={fCard} /></label>
		<label class="field"><span class="lbl">{t('stm.note')}</span><textarea rows="2" maxlength="300" placeholder={t('stm.note.ph')} bind:value={fNote}></textarea></label>
		{#if problem}<p class="error" role="alert">{problem}</p>{/if}
		{#snippet actions()}
			<button class="primary" disabled={busy} onclick={save}>{t('save')}</button>
			<button disabled={busy} onclick={remove} aria-label={t('rules.delete')} title={t('rules.delete')}><Trash2 size={18} /></button>
		{/snippet}
	</Sheet>
{/if}

<style>
	.head {
		display: flex;
		align-items: center;
		gap: 8px;
		margin-bottom: 12px;
	}
	h1 {
		display: flex;
		align-items: center;
		gap: 8px;
		margin: 0;
		font-size: 26px;
	}
	.back,
	.icon {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		flex: none;
		width: 40px;
		height: 40px;
		border: none;
		border-radius: 10px;
		background: var(--surface);
		color: inherit;
		cursor: pointer;
	}
	.tools {
		max-width: 620px;
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		margin-bottom: 12px;
	}
	.search {
		flex: 1 1 220px;
		display: flex;
		align-items: center;
		gap: 6px;
		padding-inline: 10px;
		border: 1px solid var(--line);
		border-radius: 10px;
		background: var(--surface);
	}
	.search input {
		flex: 1;
		min-width: 0;
		min-height: 42px;
		border: none;
		background: none;
		color: inherit;
		font-size: 16px;
		outline: none;
	}
	.tools select,
	.field input,
	textarea {
		box-sizing: border-box;
		min-height: 42px;
		padding: 0 10px;
		border: 1px solid var(--line);
		border-radius: 10px;
		background: var(--surface);
		color: inherit;
		font: inherit;
		font-size: 16px;
	}
	textarea {
		width: 100%;
		padding: 8px 10px;
		background: var(--bg);
	}
	.field input {
		background: var(--bg);
	}
	.bulk {
		position: sticky;
		top: 0;
		z-index: 5;
		max-width: 620px;
		box-sizing: border-box;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px;
		margin-bottom: 12px;
		padding: 8px 10px;
		border-radius: var(--r);
		background: var(--surface);
		box-shadow: 0 0 0 1px var(--accent);
	}
	.move {
		flex: 1 1 200px;
	}
	.card {
		max-width: 620px;
		box-sizing: border-box;
		padding: 8px 14px;
		border-radius: var(--r);
		background: var(--surface);
	}
	.all {
		display: flex;
		align-items: center;
		gap: 8px;
		min-height: 40px;
		font-size: 14px;
		color: var(--muted);
	}
	ul {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	li {
		display: flex;
		align-items: center;
		gap: 10px;
		border-top: 1px solid var(--line);
	}
	li input {
		flex: none;
		width: 20px;
		height: 20px;
	}
	.open {
		flex: 1;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
		min-width: 0;
		min-height: 52px;
		padding: 6px 0;
		border: none;
		background: none;
		color: inherit;
		text-align: start;
		font-size: 15px;
		cursor: pointer;
	}
	.m,
	.c {
		display: grid;
		min-width: 0;
	}
	.c {
		text-align: end;
		font-size: 14px;
	}
	.name {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		overflow-wrap: anywhere;
	}
	small {
		font-size: 12px;
		color: var(--muted);
	}
	.none {
		padding: 12px 0;
		color: var(--muted);
	}
	.lbl {
		font-size: 13px;
		color: var(--muted);
	}
	.chk {
		display: flex;
		align-items: flex-start;
		gap: 8px;
	}
	.chk small {
		display: block;
		font-size: 13px;
	}
	.field {
		display: grid;
		gap: 4px;
	}
	.error {
		color: var(--down);
	}
	.note {
		color: var(--muted);
	}
</style>
