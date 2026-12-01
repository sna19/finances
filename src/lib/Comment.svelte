<script lang="ts">
	import type { Snippet } from 'svelte';
	import MessageSquarePlus from '@lucide/svelte/icons/message-square-plus';
	import HelpIcon from './help/HelpIcon.svelte';
	import { t } from './i18n.svelte.js';

	/**
	 * A comment on a number, as a note on a cell of a spreadsheet (owner 2.12.2026: «в точности так же, как в Google
	 * Sheets или Excel… над цифрой в уголке красный треугольник»). A number that has one carries a red corner; the
	 * mouse over it — or a tap on the corner — shows the text in a small window beside the number. It is written by
	 * the right button of the mouse, Shift+F2, or the small button that appears while the number is being edited.
	 */
	interface Props {
		text: string | null | undefined;
		/** an empty text removes the comment */
		onSave?: (text: string) => unknown;
		/** shown only: the comment is edited elsewhere (a form of its own) */
		readonly?: boolean;
		children: Snippet;
	}
	let { text, onSave, readonly = false, children }: Props = $props();
	let el: HTMLElement;
	let show = $state(false);
	let editing = $state(false);
	let draft = $state('');
	let pos = $state({ top: 0, left: 0 });
	let hoverTimer: ReturnType<typeof setTimeout> | undefined;

	function place() {
		const r = el.getBoundingClientRect();
		const w = Math.min(260, window.innerWidth - 16);
		// beside the number where there is room, else under it; never off the screen
		let left = r.right + 8;
		let top = r.top;
		if (left + w > window.innerWidth - 8) {
			left = Math.max(8, Math.min(r.right - w, window.innerWidth - w - 8));
			top = r.bottom + 6;
		}
		pos = { top: Math.max(8, Math.min(top, window.innerHeight - 170)), left };
	}
	function view() {
		if (!text || show) return;
		place();
		editing = false;
		show = true;
	}
	function edit(e?: Event) {
		e?.preventDefault();
		e?.stopPropagation();
		if (readonly) return view();
		place();
		draft = text ?? '';
		editing = true;
		show = true;
	}
	async function close(save = true) {
		if (!show) return;
		const was = editing;
		show = editing = false;
		if (was && save && draft.trim() !== (text ?? '').trim()) await onSave?.(draft.trim());
	}
	function portal(node: HTMLElement) {
		document.body.appendChild(node);
		return { destroy: () => node.remove() };
	}
	const focus = (node: HTMLTextAreaElement) => {
		node.focus();
		node.setSelectionRange(node.value.length, node.value.length);
	};
</script>

<svelte:window onkeydown={(e) => show && e.key === 'Escape' && close(false)} onscroll={() => show && !editing && (show = false)} />

<!-- svelte-ignore a11y_no_static_element_interactions -->
<span
	class="cm"
	class:has={!!text}
	bind:this={el}
	onmouseenter={() => text && (hoverTimer = setTimeout(view, 250))}
	onmouseleave={() => (clearTimeout(hoverTimer), !editing && (show = false))}
	oncontextmenu={(e) => !readonly && edit(e)}
	onkeydown={(e) => !readonly && e.shiftKey && e.key === 'F2' && edit(e)}
>
	{@render children()}
	{#if text}
		{#if readonly}<span class="tri" aria-label={t('comment.title')}></span>{:else}<button type="button" class="tri" tabindex="-1" aria-label="{t('comment.title')}: {text}" onpointerdown={edit}></button>{/if}
	{:else if !readonly}
		<button type="button" class="add" tabindex="-1" aria-label={t('comment.add')} title={t('comment.add')} onpointerdown={edit}><MessageSquarePlus size={13} /></button>
	{/if}
</span>

{#if show}
	<div use:portal>
		{#if editing}<div class="veil" role="presentation" onpointerdown={() => close()}></div>{/if}
		<div class="note" class:editing role={editing ? 'dialog' : 'tooltip'} aria-label={t('comment.title')} style:top="{pos.top}px" style:left="{pos.left}px">
			{#if editing}
				<textarea rows="4" bind:value={draft} placeholder={t('comment.placeholder')} use:focus onkeydown={(e) => (e.metaKey || e.ctrlKey) && e.key === 'Enter' && close()}></textarea>
				<footer>
					<HelpIcon topic="app.comments" size={15} />
					{#if text}<button type="button" class="del" onclick={() => ((draft = ''), close())}>{t('comment.delete')}</button>{/if}
					<button type="button" class="ok" onclick={() => close()}>{t('done')}</button>
				</footer>
			{:else}
				<p>{text}</p>
			{/if}
		</div>
	</div>
{/if}

<style>
	.cm {
		position: relative;
		display: block;
		min-width: 0;
	}
	/* the red corner of a number that carries a comment */
	.tri {
		position: absolute;
		top: 1px;
		right: 1px;
		width: 0;
		height: 0;
		padding: 0;
		border: none;
		border-top: 9px solid #d93025;
		border-left: 9px solid transparent;
		background: none;
		cursor: pointer;
	}
	/* a finger needs more than nine pixels */
	button.tri::after {
		content: '';
		position: absolute;
		top: -16px;
		right: -6px;
		width: 26px;
		height: 26px;
	}
	.add {
		position: absolute;
		top: -9px;
		right: -7px;
		z-index: 3;
		display: none;
		align-items: center;
		justify-content: center;
		width: 22px;
		height: 22px;
		padding: 0;
		border: 1px solid var(--line);
		border-radius: 50%;
		background: var(--surface);
		color: var(--muted);
		cursor: pointer;
	}
	.cm:focus-within .add {
		display: inline-flex;
	}
	@media (hover: hover) {
		.cm:hover .add {
			display: inline-flex;
		}
	}
	.veil {
		position: fixed;
		inset: 0;
		z-index: 40;
	}
	.note {
		position: fixed;
		z-index: 41;
		box-sizing: border-box;
		width: min(260px, calc(100vw - 16px));
		padding: 8px 10px;
		border: 1px solid #e0c36a;
		border-radius: 4px;
		background: #fff8d6;
		color: #2b2a22;
		box-shadow: 0 6px 18px rgb(0 0 0 / 0.22);
		font-size: 13px;
		line-height: 1.4;
	}
	.note p {
		margin: 0;
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}
	.note:not(.editing) {
		pointer-events: none;
	}
	textarea {
		box-sizing: border-box;
		display: block;
		width: 100%;
		padding: 0;
		border: none;
		background: none;
		color: inherit;
		font: inherit;
		font-size: 16px;
		resize: vertical;
	}
	textarea:focus {
		outline: none;
	}
	footer {
		display: flex;
		align-items: center;
		justify-content: flex-end;
		gap: 10px;
		margin-top: 6px;
		padding-top: 6px;
		border-top: 1px solid #e0c36a;
	}
	footer button {
		padding: 2px 4px;
		border: none;
		background: none;
		color: inherit;
		font: inherit;
		font-weight: 600;
		cursor: pointer;
	}
	footer .del {
		margin-inline-end: auto;
		color: #b3261e;
		font-weight: 400;
	}
</style>
