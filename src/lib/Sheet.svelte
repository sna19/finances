<script lang="ts" module>
	/** the sheets open, the latest last: Escape closes only the one on top */
	const open: symbol[] = [];
	/** a sheet of this kind is open over the screen: a window of another kind leaves Escape to it */
	export const sheetsOpen = () => open.length > 0;
</script>

<script lang="ts">
	import { onDestroy, type Snippet } from 'svelte';
	import X from '@lucide/svelte/icons/x';
	import { t } from './i18n.svelte.js';

	/**
	 * A sheet from the bottom of the screen (one for every new window of the app): a title, what it is about under it,
	 * a close button; Escape or a tap beside it closes it. On a wide screen it stands in the middle, not wider than
	 * a phone.
	 */
	interface Props {
		title: string;
		sub?: string;
		onClose: () => void;
		children: Snippet;
		/** the buttons at its foot */
		actions?: Snippet;
	}
	let { title, sub, onClose, children, actions }: Props = $props();
	const me = Symbol();
	open.push(me);
	onDestroy(() => open.splice(open.indexOf(me), 1));
</script>

<svelte:window onkeydown={(e) => e.key === 'Escape' && open.at(-1) === me && onClose()} />

<div class="backdrop" role="presentation" onclick={onClose}></div>
<div class="sheet" role="dialog" aria-modal="true" aria-label={title}>
	<header>
		<div>
			<b>{title}</b>
			{#if sub}<small>{sub}</small>{/if}
		</div>
		<button type="button" class="close" aria-label={t('close')} title={t('close')} onclick={onClose}><X size={20} /></button>
	</header>
	<div class="body">{@render children()}</div>
	{#if actions}<div class="actions">{@render actions()}</div>{/if}
</div>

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
		padding: 8px 16px calc(env(safe-area-inset-bottom) + 14px);
		border-radius: 16px 16px 0 0;
		background: var(--surface);
		box-shadow: 0 -10px 30px rgb(0 0 0 / 0.2);
	}
	header {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 8px;
		padding-block: 6px;
	}
	header div {
		display: grid;
		gap: 2px;
		min-width: 0;
	}
	header b {
		font-size: 17px;
		overflow-wrap: anywhere;
	}
	header small {
		color: var(--muted);
		font-size: 13px;
	}
	.close {
		flex: none;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 40px;
		height: 40px;
		border: none;
		border-radius: 10px;
		background: var(--surface-2);
		color: inherit;
		cursor: pointer;
	}
	.body {
		display: flex;
		flex-direction: column;
		gap: 10px;
		overflow-y: auto;
		padding-block: 4px 8px;
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		padding-top: 8px;
		border-top: 1px solid var(--line);
	}
	.actions :global(button) {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 6px;
		min-height: 46px;
		padding: 0 16px;
		border: 1px solid var(--line);
		border-radius: 12px;
		background: none;
		color: inherit;
		font-size: 15px;
		cursor: pointer;
	}
	.actions :global(button.primary) {
		flex: 1;
		border: none;
		background: var(--accent);
		color: var(--accent-text);
		font-weight: 700;
	}
	.actions :global(button:disabled) {
		opacity: 0.5;
	}
</style>
