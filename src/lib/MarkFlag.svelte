<script lang="ts">
	import Flag from '@lucide/svelte/icons/flag';
	import { markFor, marks } from './diary.svelte.js';
	import { t } from './i18n.svelte.js';

	/**
	 * A mark «to deal with» (the owner 6.12.2026: «просматривая текущий месяц, я должен помечать расходы, которые
	 * обязательно должны быть обработаны — одним нажатием и написать пару слов от себя; это может быть категория,
	 * группа или расход»): one tap opens the diary's composer with a task «проверить» about the thing, the words at
	 * once. The same flag everywhere — a category's or a group's row, a record of the journal or of «Из чего сумма»;
	 * marked and still waiting, it is filled, with the number of the marks when there are many.
	 */
	interface Props {
		/** the subjects it is marked by: the first is the one a new mark is written with */
		subjects: string[];
		/** what the thing is called in the diary */
		label: string;
		/** whose words, where it is plain */
		personId?: number | null;
		size?: number;
	}
	let { subjects, label, personId = null, size = 15 }: Props = $props();
	const n = $derived(subjects.reduce((k, s) => k + (marks.open[s] ?? 0), 0));
	const name = $derived(n ? `${t('mark.marked')} (${n}): ${label}` : `${t('mark.add')}: ${label}`);
</script>

<button class="mark" class:on={n > 0} aria-label={name} title={n ? t('mark.marked') : t('mark.add')} onclick={(e) => (e.stopPropagation(), markFor(subjects[0], label, personId))}
	><Flag {size} fill={n ? 'currentColor' : 'none'} />{#if n > 1}<b class="num">{n}</b>{/if}</button
>

<style>
	.mark {
		flex: none;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 1px;
		min-width: 24px;
		min-height: 28px;
		padding: 0 2px;
		border: none;
		border-radius: 8px;
		background: none;
		color: var(--muted);
		opacity: 0.55;
		cursor: pointer;
	}
	.mark:hover,
	.mark:focus-visible {
		opacity: 1;
		background: var(--surface-2);
	}
	.mark.on {
		opacity: 1;
		color: #c2410c;
	}
	b {
		font-size: 11px;
	}
	@media (prefers-color-scheme: dark) {
		.mark.on {
			color: #fb923c;
		}
	}
</style>
