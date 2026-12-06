<script lang="ts">
	import Money from './Money.svelte';
	import { isSum } from './money.js';

	/**
	 * An amount typed as in the spreadsheet — a number or a sum («330+300») — that at rest reads as money does
	 * everywhere else (Money): the field is under it, and shows what was typed once it is entered. Enter goes down
	 * its column (`col`).
	 */
	interface Props {
		value: number | null;
		expr: string | null;
		label: string;
		col: string;
		onCommit: (text: string) => Promise<string | null>;
		/** a secondary figure (a plan beside a fact) */
		quiet?: boolean;
		placeholder?: string;
	}
	let { value, expr, label, col, onCommit, quiet = false, placeholder = '0' }: Props = $props();
	let focused = $state(false);
	let draft = $state('');
	let error = $state<string | null>(null);

	async function commit() {
		focused = false;
		if (draft.trim() === (expr ?? '')) return (error = null);
		error = await onCommit(draft);
	}
	function key(e: KeyboardEvent) {
		if (e.key !== 'Enter') return;
		e.preventDefault();
		const all = [...document.querySelectorAll<HTMLInputElement>(`input[data-col="${col}"]`)];
		const next = all[all.indexOf(e.currentTarget as HTMLInputElement) + 1];
		if (next) next.focus();
		else (e.currentTarget as HTMLInputElement).blur();
	}
</script>

<span class="mi" class:quiet class:bad={!!error} class:focused title={error ?? (isSum(expr) ? `= ${expr}` : undefined)}>
	<input
		class="num"
		data-col={col}
		inputmode="text"
		autocomplete="off"
		aria-label={label}
		aria-invalid={!!error}
		placeholder={focused ? placeholder : ''}
		value={focused ? draft : ''}
		onfocus={(e) => {
			draft = expr ?? '';
			focused = true;
			// at once, not a moment later: a later select would swallow the first typed digits
			e.currentTarget.value = draft;
			e.currentTarget.select();
		}}
		oninput={(e) => (draft = e.currentTarget.value)}
		onblur={commit}
		onkeydown={key}
	/>
	{#if !focused}<span class="show" aria-hidden="true">{#if value === null}<i>—<small class="ghost">,00</small></i>{:else}<Money {value} />{/if}{#if isSum(expr)}<b class="sumdot" title="= {expr}"></b>{/if}</span>{/if}
</span>

<style>
	.mi {
		position: relative;
		display: block;
		min-width: 0;
	}
	input {
		box-sizing: border-box;
		width: 100%;
		min-width: 0;
		min-height: 36px;
		padding: 0 8px;
		border: 1px solid transparent;
		border-radius: 8px;
		background: none;
		text-align: right;
		font-weight: 600;
	}
	.mi:hover input {
		border-color: var(--line);
	}
	input:focus {
		outline: none;
		border-color: var(--text);
		background: var(--bg);
	}
	.bad input {
		border-color: var(--down);
	}
	.show {
		position: absolute;
		inset: 0;
		display: flex;
		align-items: center;
		justify-content: flex-end;
		gap: 4px;
		padding: 0 9px;
		direction: ltr;
		font-weight: 600;
		pointer-events: none;
		white-space: nowrap;
	}
	.quiet .show {
		font-weight: 400;
		color: var(--muted);
	}
	.show i {
		font-style: normal;
		font-weight: 400;
		color: var(--muted);
	}
	/* nothing entered stands on the same edge as the shekels of the figures above and below it */
	.ghost {
		visibility: hidden;
		font-size: 0.74em;
		font-weight: 500;
	}
	/* a sum of several («330+300»): a small mark, the parts are in the field once it is entered */
	.sumdot {
		order: -1;
		width: 5px;
		height: 5px;
		border-radius: 50%;
		background: var(--muted);
		opacity: 0.7;
	}
</style>
