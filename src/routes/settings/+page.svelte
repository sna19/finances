<script lang="ts">
	import { onMount } from 'svelte';
	import Plus from '@lucide/svelte/icons/plus';
	import { colorOf, paletteKeys } from '#lib/palette.js';
	import { i18n, t, type Key } from '#lib/i18n.svelte.js';

	/** Who keeps the budget and with what: the two people (name, colour) and their cards, accounts and cash. */
	interface Person {
		id: number;
		name: string;
		color: string;
	}
	interface Account {
		id: number;
		personId: number;
		kind: 'card' | 'bank' | 'cash';
		name: string;
		joint: boolean;
		archived: boolean;
	}
	let people = $state<Person[]>([]);
	let accounts = $state<Account[]>([]);
	let problem = $state<string | null>(null);
	let draft = $state<{ personId: number; kind: Account['kind']; name: string } | null>(null);
	let showArchived = $state(false);
	const KINDS: Account['kind'][] = ['card', 'bank', 'cash'];
	const dark = typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches;
	const tint = (k: string) => colorOf(k)[dark ? 'dark' : 'light'];

	async function send(body?: Record<string, unknown>) {
		const r = await fetch('/api/setup', body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : undefined).catch(() => null);
		const j = r ? await r.json().catch(() => ({})) : {};
		if (!r?.ok) return (problem = j.message ?? t('error.net')), false;
		people = j.people;
		accounts = j.accounts;
		problem = null;
		return true;
	}
	onMount(() => send());
	async function addAccount() {
		if (draft && (await send({ action: 'account', ...draft }))) draft = null;
	}
</script>

<h1>{t('settings.title')}</h1>
{#if problem}<p class="error" role="alert">{problem}</p>{/if}

<section class="card">
	<h2>{t('settings.people')}</h2>
	{#each people as p (p.id)}
		<div class="prow" style:--c={tint(p.color)}>
			<span class="dot"></span>
			<input value={p.name} maxlength="40" aria-label={t('setup.name')} onchange={(e) => send({ action: 'person', id: p.id, name: e.currentTarget.value })} />
			<div class="colors" role="radiogroup" aria-label={p.name}>
				{#each paletteKeys as k (k)}
					<button role="radio" aria-checked={p.color === k} class:on={p.color === k} style:--sw={tint(k)} aria-label={colorOf(k).name[i18n.lang === 'he' ? 1 : 0]} onclick={() => send({ action: 'person', id: p.id, color: k })}></button>
				{/each}
			</div>
		</div>
	{/each}
</section>

<section class="card">
	<h2>{t('settings.accounts')}</h2>
	<p class="muted">{t('settings.accounts.hint')}</p>
	{#each people as p (p.id)}
		{@const list = accounts.filter((a) => a.personId === p.id && (showArchived || !a.archived))}
		<div class="owner" style:--c={tint(p.color)}>
			<h3><span class="dot"></span>{p.name}<button class="add" aria-label="{t('settings.add')}: {p.name}" onclick={() => (draft = { personId: p.id, kind: 'card', name: '' })}><Plus size={16} /></button></h3>
			{#each list as a (a.id)}
				<div class="arow" class:archived={a.archived}>
					<select value={a.kind} aria-label={t('kind.card')} onchange={(e) => send({ action: 'account', id: a.id, kind: e.currentTarget.value })}>
						{#each KINDS as k (k)}<option value={k}>{t(`kind.${k}` as Key)}</option>{/each}
					</select>
					<input value={a.name} maxlength="80" aria-label={t('acc.name')} onchange={(e) => send({ action: 'account', id: a.id, name: e.currentTarget.value })} />
					<label class="joint"><input type="checkbox" checked={a.joint} onchange={(e) => send({ action: 'account', id: a.id, joint: e.currentTarget.checked })} /> {t('acc.joint')}</label>
					<button class="link" onclick={() => send({ action: 'account', id: a.id, archived: !a.archived })}>{a.archived ? t('acc.restore') : t('acc.archive')}</button>
				</div>
			{/each}
			{#if draft && draft.personId === p.id}
				{@const d = draft}
				<div class="arow new">
					<select bind:value={d.kind} aria-label={t('kind.card')}>
						{#each KINDS as k (k)}<option value={k}>{t(`kind.${k}` as Key)}</option>{/each}
					</select>
					<!-- svelte-ignore a11y_autofocus -->
					<input bind:value={d.name} maxlength="80" placeholder={t('acc.name')} aria-label={t('acc.name')} autofocus onkeydown={(e) => e.key === 'Enter' && d.name.trim() && addAccount()} />
					<button class="primary" disabled={!d.name.trim()} onclick={addAccount}>{t('settings.add')}</button>
					<button class="link" onclick={() => (draft = null)}>{t('cancel')}</button>
				</div>
			{/if}
		</div>
	{/each}
	{#if accounts.some((a) => a.archived)}
		<label class="joint"><input type="checkbox" bind:checked={showArchived} /> {t('acc.archived')}</label>
	{/if}
</section>

<style>
	h1 {
		margin: 8px 0 12px;
		font-size: 26px;
	}
	.card {
		margin-bottom: 12px;
		padding: 12px 14px;
		border-radius: var(--r);
		background: var(--surface);
	}
	h2 {
		margin: 0 0 8px;
		font-size: 18px;
	}
	h3 {
		display: flex;
		align-items: center;
		gap: 8px;
		margin: 14px 0 6px;
		font-size: 15px;
	}
	.muted {
		margin: 0;
		font-size: 13px;
		color: var(--muted);
	}
	.dot {
		flex: none;
		width: 10px;
		height: 10px;
		border-radius: 50%;
		background: var(--c);
	}
	.prow,
	.arow {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px;
		padding: 4px 0;
	}
	.owner {
		padding-inline-start: 10px;
		border-inline-start: 4px solid var(--c);
	}
	input:not([type='checkbox']),
	select {
		box-sizing: border-box;
		min-height: 40px;
		padding: 0 10px;
		border: 1px solid var(--line);
		border-radius: 10px;
		background: var(--bg);
	}
	.prow input,
	.arow input:not([type='checkbox']) {
		flex: 1;
		min-width: 9em;
	}
	.archived input,
	.archived select {
		opacity: 0.55;
	}
	.joint {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		font-size: 13px;
		color: var(--muted);
	}
	.colors {
		display: flex;
		gap: 8px;
	}
	.colors button {
		width: 28px;
		height: 28px;
		border: 2px solid transparent;
		border-radius: 50%;
		background: var(--sw);
		background-clip: padding-box;
		cursor: pointer;
	}
	.colors button.on {
		border-color: var(--text);
		box-shadow: inset 0 0 0 2px var(--surface);
	}
	.add {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 28px;
		height: 28px;
		border: none;
		border-radius: 8px;
		background: var(--surface-2);
		cursor: pointer;
	}
	.link {
		min-height: 36px;
		border: none;
		background: none;
		color: var(--muted);
		font-size: 13px;
		cursor: pointer;
	}
	.primary {
		min-height: 40px;
		padding: 0 14px;
		border: none;
		border-radius: 10px;
		background: var(--accent);
		color: var(--accent-text);
		font-weight: 700;
		cursor: pointer;
	}
	.primary:disabled {
		opacity: 0.5;
	}
	.error {
		color: var(--down);
	}
</style>
