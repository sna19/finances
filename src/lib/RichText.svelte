<script lang="ts">
	import Bold from '@lucide/svelte/icons/bold';
	import Italic from '@lucide/svelte/icons/italic';
	import Underline from '@lucide/svelte/icons/underline';
	import Highlighter from '@lucide/svelte/icons/highlighter';
	import List from '@lucide/svelte/icons/list';
	import RemoveFormatting from '@lucide/svelte/icons/remove-formatting';
	import { cleanRich } from './rich.js';
	import { t } from './i18n.svelte.js';

	/**
	 * A few words of one's own with a little formatting (owner 3.12.2026: «богатый редактор, с пометкой и
	 * выделениями»): bold, italic, underline, a highlight, a list. What is written is kept when the field is left.
	 */
	interface Props {
		value: string | null | undefined;
		placeholder?: string;
		label: string;
		onChange: (html: string) => unknown;
		/** the words are written at once: the field takes the focus when it opens */
		autofocus?: boolean;
	}
	let { value, placeholder = '', label, onChange, autofocus = false }: Props = $props();
	let el: HTMLDivElement;
	let focused = $state(false);

	$effect(() => {
		if (autofocus && el) el.focus();
	});
	// what is kept comes in while the field is not being written in
	$effect(() => {
		const html = cleanRich(value) ?? '';
		if (el && !focused && el.innerHTML !== html) el.innerHTML = html;
	});

	/**
	 * The browser marks a highlight by a style — on a span of its own, or on an element that is already there
	 * (a bold one): either becomes a plain <mark>, the only form that is kept; styles and bare spans go.
	 */
	function normalize() {
		for (const e of [...el.querySelectorAll<HTMLElement>('[style]')]) {
			const bg = e.style.backgroundColor;
			if (bg && bg !== 'transparent' && !e.closest('mark')) {
				const mark = document.createElement('mark');
				mark.append(...e.childNodes);
				e.append(mark);
			}
			e.removeAttribute('style');
		}
		for (const e of [...el.querySelectorAll<HTMLElement>('span, font')]) e.replaceWith(...e.childNodes);
	}
	function cmd(name: string, arg?: string) {
		el.focus();
		document.execCommand('styleWithCSS', false, 'false');
		document.execCommand(name, false, arg);
	}
	function highlight() {
		el.focus();
		const node = getSelection()?.anchorNode;
		const inside = (node instanceof Element ? node : node?.parentElement)?.closest('mark');
		if (inside && el.contains(inside)) inside.replaceWith(...inside.childNodes);
		else {
			document.execCommand('styleWithCSS', false, 'true');
			document.execCommand('hiliteColor', false, '#ffe66d');
			normalize();
		}
	}
	function clear() {
		cmd('removeFormat');
		for (const m of [...el.querySelectorAll('mark')]) if (getSelection()?.containsNode(m, true)) m.replaceWith(...m.childNodes);
	}
	function leave() {
		focused = false;
		normalize();
		const html = cleanRich(el.innerHTML) ?? '';
		if (html !== (cleanRich(value) ?? '')) onChange(html);
	}
	const keep = (e: Event) => e.preventDefault();
</script>

<div class="rt" class:focused>
	<div class="bar" role="toolbar" aria-label={label}>
		<button type="button" aria-label={t('rich.bold')} title={t('rich.bold')} onpointerdown={keep} onclick={() => cmd('bold')}><Bold size={16} /></button>
		<button type="button" aria-label={t('rich.italic')} title={t('rich.italic')} onpointerdown={keep} onclick={() => cmd('italic')}><Italic size={16} /></button>
		<button type="button" aria-label={t('rich.underline')} title={t('rich.underline')} onpointerdown={keep} onclick={() => cmd('underline')}><Underline size={16} /></button>
		<button type="button" class="hl" aria-label={t('rich.mark')} title={t('rich.mark')} onpointerdown={keep} onclick={highlight}><Highlighter size={16} /></button>
		<button type="button" aria-label={t('rich.list')} title={t('rich.list')} onpointerdown={keep} onclick={() => cmd('insertUnorderedList')}><List size={16} /></button>
		<button type="button" aria-label={t('rich.clear')} title={t('rich.clear')} onpointerdown={keep} onclick={clear}><RemoveFormatting size={16} /></button>
	</div>
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div class="body rich" dir="auto" bind:this={el} contenteditable="true" role="textbox" aria-multiline="true" aria-label={label} data-placeholder={placeholder} onfocus={() => (focused = true)} onblur={leave}></div>
</div>

<style>
	.rt {
		border: 1px solid var(--line);
		border-radius: 10px;
		background: var(--bg);
	}
	.rt.focused {
		border-color: var(--text);
	}
	.bar {
		display: flex;
		gap: 2px;
		padding: 4px;
		border-bottom: 1px solid var(--line);
	}
	.bar button {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 34px;
		height: 32px;
		padding: 0;
		border: none;
		border-radius: 6px;
		background: none;
		color: var(--muted);
		cursor: pointer;
	}
	.bar button:hover {
		background: var(--surface-2);
		color: var(--text);
	}
	.bar .hl {
		color: #b58900;
	}
	.body {
		min-height: 64px;
		max-height: 40dvh;
		padding: 8px 10px;
		font-size: 16px;
		line-height: 1.4;
		overflow-y: auto;
		outline: none;
		overflow-wrap: anywhere;
	}
	.body:empty::before {
		content: attr(data-placeholder);
		color: var(--muted);
	}
</style>
