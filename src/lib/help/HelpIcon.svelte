<script lang="ts">
	import CircleHelp from '@lucide/svelte/icons/circle-help';
	import { i18n } from '../i18n.svelte.js';
	import { PART_LABELS, TOPICS } from './topics.js';

	/**
	 * The «?» of a block: opens its help — what it is, the idea, the steps, a line to remember, the usual trap — in
	 * the language of the screen.
	 */
	let { topic, size = 18 }: { topic: string; size?: number } = $props();
	let open = $state(false);
	const tp = $derived(TOPICS[topic]?.[i18n.lang]);
	const labels = $derived(PART_LABELS[i18n.lang]);
	/** the texts are the app's own: only «**» is turned into a mark of weight */
	/**
	 * The sheet lives at the end of the page, not where the «?» stands: a block that measures itself (a container
	 * query) would otherwise hold a fixed sheet inside its own box.
	 */
	function portal(node: HTMLElement) {
		document.body.appendChild(node);
		return { destroy: () => node.remove() };
	}
	const rich = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
</script>

{#if tp}
	<button class="q" aria-label="{labels.what}: {tp.title}" aria-haspopup="dialog" onclick={(e) => (e.stopPropagation(), (open = true))}><CircleHelp {size} /></button>
	{#if open}
		<div use:portal>
		<div class="backdrop" role="presentation" onclick={() => (open = false)}></div>
		<div class="sheet" role="dialog" aria-label={tp.title} dir={i18n.lang === 'he' ? 'rtl' : 'ltr'}>
			<header><h2>{tp.title}</h2><button class="x" onclick={() => (open = false)} aria-label="×">×</button></header>
			<div class="body">
				<p><b>{labels.what}.</b> {@html rich(tp.what)}</p>
				<p><b>{labels.idea}.</b> {@html rich(tp.idea)}</p>
				<p class="lbl"><b>{labels.how}</b></p>
				<ol>{#each tp.how as step (step)}<li>{@html rich(step)}</li>{/each}</ol>
				<p class="remind"><b>{labels.remind}.</b> {@html rich(tp.remind)}</p>
				<p class="trap"><b>{labels.trap}.</b> {@html rich(tp.trap)}</p>
			</div>
		</div>
		</div>
	{/if}
{/if}

<style>
	.q {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		flex: none;
		width: 28px;
		height: 28px;
		padding: 0;
		border: none;
		border-radius: 50%;
		background: none;
		color: var(--muted);
		vertical-align: middle;
		cursor: pointer;
	}
	.q:hover {
		color: var(--text);
	}
	.backdrop {
		position: fixed;
		inset: 0;
		z-index: 50;
		background: rgb(0 0 0 / 0.35);
	}
	.sheet {
		position: fixed;
		inset-inline: 0;
		bottom: 0;
		z-index: 51;
		max-width: 620px;
		max-height: 86vh;
		margin: 0 auto;
		display: flex;
		flex-direction: column;
		padding: 10px 18px calc(env(safe-area-inset-bottom) + 18px);
		border-radius: 16px 16px 0 0;
		background: var(--surface);
		box-shadow: 0 -10px 30px rgb(0 0 0 / 0.2);
		/* the help is read as a text, whatever block it was opened from */
		color: var(--text);
		font-size: 15px;
		font-weight: 400;
		font-style: normal;
		letter-spacing: 0;
		text-transform: none;
		text-align: start;
		white-space: normal;
	}
	header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		min-height: 44px;
	}
	h2 {
		margin: 0;
		font-size: 19px;
	}
	.x {
		width: 36px;
		height: 36px;
		border: none;
		background: none;
		color: var(--muted);
		font-size: 24px;
		line-height: 1;
		cursor: pointer;
	}
	.body {
		overflow-y: auto;
		line-height: 1.5;
	}
	p {
		margin: 0 0 10px;
	}
	.lbl {
		margin-bottom: 4px;
	}
	ol {
		margin: 0 0 12px;
		padding-inline-start: 1.4em;
	}
	li {
		margin-bottom: 6px;
	}
	.remind {
		padding: 8px 12px;
		border-radius: 10px;
		background: var(--surface-2);
	}
	.trap {
		padding: 8px 12px;
		border-radius: 10px;
		border-inline-start: 3px solid var(--down);
		background: var(--surface-2);
	}
</style>
