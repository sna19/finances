<script lang="ts">
	import ChevronLeft from '@lucide/svelte/icons/chevron-left';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import { addMonths, periodOf } from './money.js';
	import { ui } from './ui.svelte.js';
	import { monthName, t } from './i18n.svelte.js';

	/** The month looked at: back, forward, and a tap on its name — to the current one */
	let { month, onGo }: { month: string; onGo: (m: string) => void } = $props();
</script>

<div class="monthnav">
	<button aria-label={t('month.prev')} onclick={() => onGo(addMonths(month, -1))}><ChevronLeft size={20} class="flip" /></button>
	<button class="mname" title={t('month.today')} onclick={() => onGo(ui.now)}>{monthName(month)}{#if ui.period.day > 1}<small class="num">{periodOf(month, ui.period).from.slice(5).split('-').reverse().join('.')} – {periodOf(month, ui.period).to.slice(5).split('-').reverse().join('.')}</small>{/if}</button>
	<button aria-label={t('month.next')} onclick={() => onGo(addMonths(month, 1))}><ChevronRight size={20} class="flip" /></button>
</div>

<style>
	.monthnav {
		display: flex;
		align-items: center;
		gap: 2px;
		padding: 2px;
		border-radius: var(--r);
		background: var(--surface);
	}
	button {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-width: 40px;
		min-height: 40px;
		border: none;
		border-radius: 10px;
		background: none;
		cursor: pointer;
	}
	.mname {
		min-width: 9.5em;
		flex-direction: column;
		font-weight: 700;
		line-height: 1.15;
	}
	.mname small {
		font-size: 11px;
		font-weight: 400;
		color: var(--muted);
	}
	:global([dir='rtl'] .flip) {
		transform: scaleX(-1);
	}
</style>
