<script lang="ts">
	import type { Category } from './frame.js';
	import { t } from './i18n.svelte.js';

	/**
	 * A category picked in one tap (one widget everywhere — a record of the journal, a merchant of a statement, a rule):
	 * the likely ones stand as buttons — a hint first, then the ones used lately — and every category is in the list
	 * under its group.
	 */
	interface Props {
		categories: Category[];
		value: number | null;
		/** the categories to offer first: a hint, the latest used */
		quick?: (number | null)[];
		/** how many buttons at most */
		max?: number;
		label?: string;
		onPick: (id: number) => void;
	}
	let { categories, value, quick = [], max = 6, label = t('frame.cat'), onPick }: Props = $props();

	const live = $derived(categories.filter((c) => !c.archived || c.id === value));
	const groups = $derived(live.filter((c) => c.isGroup).map((g) => ({ g, items: live.filter((c) => !c.isGroup && c.parentId === g.id) })).filter((x) => x.items.length));
	const loose = $derived(live.filter((c) => !c.isGroup && c.parentId === null));
	const buttons = $derived(
		[...new Set(quick.filter((id): id is number => id !== null))]
			.map((id) => live.find((c) => c.id === id && !c.isGroup))
			.filter((c): c is Category => !!c)
			.slice(0, max)
	);
</script>

{#if buttons.length}
	<div class="quick">
		{#each buttons as c (c.id)}<button type="button" class:on={value === c.id} aria-pressed={value === c.id} onclick={() => onPick(c.id)}>{c.name}</button>{/each}
	</div>
{/if}
<select aria-label={label} value={value} onchange={(e) => onPick(Number(e.currentTarget.value))}>
	<option value={null} disabled selected={value === null}>{t('exp.pick')}</option>
	{#each loose as c (c.id)}<option value={c.id}>{c.name}</option>{/each}
	{#each groups as x (x.g.id)}
		<optgroup label={x.g.name}>
			{#each x.items as c (c.id)}<option value={c.id}>{c.name}</option>{/each}
		</optgroup>
	{/each}
</select>

<style>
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
		color: inherit;
		font-size: 14px;
		cursor: pointer;
	}
	.quick button.on {
		border-color: var(--text);
		background: var(--text);
		color: var(--bg);
		font-weight: 600;
	}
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
</style>
