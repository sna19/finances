<script lang="ts">
	import { colorOf } from './palette.js';
	import { t } from './i18n.svelte.js';
	import { ui } from './ui.svelte.js';

	/** Whose records: one person, the other, or both together — the same choice on every screen */
	let { people }: { people: { id: number; name: string; color: string }[] } = $props();
</script>

<div class="views" role="radiogroup" aria-label={t('view.all')}>
	{#each people as p (p.id)}
		<button role="radio" aria-checked={ui.view === p.id} class:on={ui.view === p.id} style:--c={colorOf(p.color)[ui.dark ? 'dark' : 'light']} onclick={() => ui.setView(p.id)}><span class="dot"></span>{p.name}</button>
	{/each}
	<button role="radio" aria-checked={ui.view === 'all'} class:on={ui.view === 'all'} onclick={() => ui.setView('all')}>{t('view.all')}</button>
</div>

<style>
	.views {
		/* a switch of three is a small thing: it keeps a hand's width, it is not stretched over a wide screen */
		max-width: 420px;
		display: flex;
		gap: 2px;
		padding: 2px;
		margin-bottom: 12px;
		border-radius: var(--r);
		background: var(--surface-2);
	}
	button {
		flex: 1;
		min-width: 0;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 8px;
		min-height: 40px;
		border: none;
		border-radius: 10px;
		background: none;
		color: var(--muted);
		cursor: pointer;
	}
	button.on {
		background: var(--surface);
		color: var(--text);
		font-weight: 700;
		box-shadow: 0 1px 3px rgb(0 0 0 / 0.12);
	}
	.dot {
		flex: none;
		width: 10px;
		height: 10px;
		border-radius: 50%;
		background: var(--c);
	}
</style>
