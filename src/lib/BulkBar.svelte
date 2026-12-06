<script lang="ts">
	import type { Snippet } from 'svelte';
	import X from '@lucide/svelte/icons/x';
	import CategoryPick from './CategoryPick.svelte';
	import type { Category } from './frame.js';
	import { t } from './i18n.svelte.js';

	/**
	 * Several items picked at once get one answer (one bar everywhere — the rules, the statement's merchants): how many
	 * are picked, the category for all of them, the list's own actions as icons, and «drop the choice». It stays on top
	 * while the list scrolls.
	 */
	interface Props {
		n: number;
		categories: Category[];
		/** the likely categories, as CategoryPick's buttons */
		quick?: (number | null)[];
		label: string;
		disabled?: boolean;
		onPick: (id: number) => void;
		onClear: () => void;
		/** the list's own actions (icon buttons) */
		children?: Snippet;
	}
	let { n, categories, quick = [], label, disabled = false, onPick, onClear, children }: Props = $props();
</script>

<div class="bulk" role="toolbar" aria-label={label}>
	<div class="top">
		<b>{t('rules.picked')}: {n}</b>
		{@render children?.()}
		<button class="icon" aria-label={t('bulk.clear')} title={t('bulk.clear')} onclick={onClear}><X size={18} /></button>
	</div>
	<div class="move" class:off={disabled}><CategoryPick {categories} value={null} {quick} max={4} {label} {onPick} /></div>
</div>

<style>
	.bulk {
		position: sticky;
		/* under the page's own sticky bar, when it has one */
		top: var(--bulk-top, 0);
		z-index: 5;
		max-width: 620px;
		box-sizing: border-box;
		display: grid;
		gap: 8px;
		margin-bottom: 12px;
		padding: 8px 10px;
		border-radius: var(--r);
		background: var(--surface);
		box-shadow: 0 0 0 1px var(--accent);
	}
	.top {
		display: flex;
		align-items: center;
		gap: 8px;
	}
	.top b {
		flex: 1;
	}
	.move {
		display: grid;
		gap: 6px;
	}
	.off {
		pointer-events: none;
		opacity: 0.5;
	}
	.bulk :global(.icon) {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		flex: none;
		width: 40px;
		height: 40px;
		border: none;
		border-radius: 10px;
		background: var(--surface-2);
		color: inherit;
		cursor: pointer;
	}
</style>
