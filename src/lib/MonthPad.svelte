<script lang="ts">
	import NotebookPen from '@lucide/svelte/icons/notebook-pen';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import Maximize2 from '@lucide/svelte/icons/maximize-2';
	import Minimize2 from '@lucide/svelte/icons/minimize-2';
	import Check from '@lucide/svelte/icons/check';
	import RichText from './RichText.svelte';
	import HelpIcon from './help/HelpIcon.svelte';
	import { PAD_MAX, richText } from './rich.js';
	import { t } from './i18n.svelte.js';

	/**
	 * The month's notepad (owner 10.12.2026: «тупо открыл калькулятор и посчитал. Но у меня не было куда записать
	 * контрольные суммы… по умолчанию свёрнут, открывается на пол-экрана с возможностью развернуть на весь… не
	 * зависит от выбора человека»). Folded it is one line with its first words; open — half the screen; full — the
	 * whole screen. What is written is kept while it is written.
	 */
	interface Props {
		month: string;
		value: string | null;
		onSave: (html: string) => Promise<unknown>;
	}
	let { month, value, onSave }: Props = $props();
	let open = $state(false);
	let full = $state(false);
	let saved = $state<'idle' | 'saving' | 'saved' | 'failed'>('idle');
	const words = $derived(richText(value));

	async function save(html: string) {
		saved = 'saving';
		try {
			await onSave(html);
			saved = 'saved';
		} catch {
			saved = 'failed';
		}
	}
	function toggle() {
		open = !open;
		if (!open) full = false;
	}
	function key(e: KeyboardEvent) {
		if (e.key === 'Escape' && full) full = false;
	}
</script>

<svelte:window onkeydown={key} />

<section class="pad" class:open class:full aria-label={t('pad.title')}>
	<header>
		<button type="button" class="head" aria-expanded={open} onclick={toggle}>
			<span class="arrow" class:up={open}><ChevronDown size={18} /></span>
			<NotebookPen size={18} />
			<h2>{t('pad.title')}</h2>
			{#if !open}<span class="peek">{words || t('pad.empty')}</span>{/if}
		</button>
		{#if open}
			<span class="state" aria-live="polite">
				{#if saved === 'saving'}{t('pad.saving')}{:else if saved === 'saved'}<Check size={14} /> {t('pad.saved')}{:else if saved === 'failed'}<span class="bad">{t('pad.failed')}</span>{/if}
			</span>
			<button type="button" class="icon" aria-label={t(full ? 'pad.half' : 'pad.full')} title={t(full ? 'pad.half' : 'pad.full')} onclick={() => (full = !full)}>
				{#if full}<Minimize2 size={18} />{:else}<Maximize2 size={18} />{/if}
			</button>
		{/if}
		<HelpIcon topic="balance.pad" />
	</header>
	{#if open}
		<div class="area">
			{#key month}
				<RichText {value} label={t('pad.title')} placeholder={t('pad.placeholder')} max={PAD_MAX} fill saveAfter={1200} onChange={save} />
			{/key}
		</div>
	{/if}
</section>

<style>
	.pad {
		margin-bottom: 12px;
		padding: 10px 14px;
		border-radius: var(--r);
		background: var(--surface);
	}
	.pad header {
		display: flex;
		align-items: center;
		gap: 6px;
	}
	.head {
		display: flex;
		flex: 1;
		min-width: 0;
		align-items: center;
		gap: 8px;
		padding: 0;
		border: none;
		background: none;
		color: inherit;
		font: inherit;
		text-align: start;
		cursor: pointer;
	}
	.head h2 {
		margin: 0;
		font-size: 1.05rem;
		white-space: nowrap;
	}
	.arrow {
		display: inline-flex;
		color: var(--muted);
		transform: rotate(-90deg);
		transition: transform 0.15s;
	}
	:global([dir='rtl']) .arrow {
		transform: rotate(90deg);
	}
	.arrow.up,
	:global([dir='rtl']) .arrow.up {
		transform: none;
	}
	.peek {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		color: var(--muted);
		font-size: 0.9rem;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.state {
		display: inline-flex;
		align-items: center;
		gap: 3px;
		color: var(--muted);
		font-size: 0.8rem;
		white-space: nowrap;
	}
	.bad {
		color: var(--neg, #c0392b);
	}
	.icon {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 36px;
		height: 36px;
		padding: 0;
		border: none;
		border-radius: 8px;
		background: none;
		color: var(--muted);
		cursor: pointer;
	}
	.icon:hover {
		background: var(--surface-2);
		color: var(--text);
	}
	.area {
		height: 50dvh;
		margin-block-start: 10px;
	}
	.full {
		position: fixed;
		inset: 0;
		z-index: 60;
		display: flex;
		flex-direction: column;
		margin: 0;
		border-radius: 0;
		padding-block: max(12px, env(safe-area-inset-top)) max(12px, env(safe-area-inset-bottom));
		padding-inline: max(12px, env(safe-area-inset-left)) max(12px, env(safe-area-inset-right));
		background: var(--bg);
	}
	.full .area {
		flex: 1;
		height: auto;
		min-height: 0;
	}
</style>
