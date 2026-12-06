<script lang="ts">
	import Money from './Money.svelte';
	import { isSum } from './money.js';

	/**
	 * An amount typed as in the spreadsheet: a number or a sum («330+300»). At rest it reads as money does everywhere
	 * (Money: the agorot smaller, always two places), so a column lines up on its decimal point in both languages —
	 * nothing entered stands on the shekels' edge too; entered, it shows what was typed. Enter goes down its column.
	 */
	interface Props {
		value: number | null;
		expr: string | null;
		label: string;
		col: string;
		onCommit: (text: string) => Promise<string | null>;
		quiet?: boolean;
		/** shown, not typed into: the plan of an approved month, any number of a closed one; `lockedHint` says why */
		locked?: boolean;
		lockedHint?: string;
	}
	let { value, expr, label, col, onCommit, quiet = false, locked = false, lockedHint }: Props = $props();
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

<span class="ai" class:quiet class:focused>
<input
	class="num"
	class:bad={!!error}
	class:quiet
	class:locked
	readonly={locked}
	data-col={col}
	inputmode="text"
	autocomplete="off"
	aria-label={label}
	aria-invalid={!!error}
	title={error ?? (locked ? lockedHint : isSum(expr) ? `= ${expr}` : undefined)}
	value={focused ? draft : ''}
	onfocus={(e) => {
		if (locked) return;
		draft = expr ?? '';
		focused = true;
		e.currentTarget.value = draft;
		e.currentTarget.select();
	}}
	oninput={(e) => (draft = e.currentTarget.value)}
	onblur={() => !locked && focused && commit()}
	onkeydown={key}
/>
{#if !focused}<span class="show" aria-hidden="true">{#if value === null}<i>—<small class="ghost">,00</small></i>{:else}<Money {value} />{/if}</span>{/if}
</span>

<style>
	.ai {
		position: relative;
		display: block;
		min-width: 0;
	}
	.show {
		position: absolute;
		inset: 0;
		display: flex;
		align-items: center;
		justify-content: flex-end;
		padding: 0 7px;
		direction: ltr;
		font-weight: 600;
		pointer-events: none;
		white-space: nowrap;
		overflow: hidden;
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
	.ghost {
		visibility: hidden;
		font-size: 0.74em;
	}
	input {
		box-sizing: border-box;
		width: 100%;
		min-width: 0;
		min-height: 34px;
		padding: 0 6px;
		border: 1px solid transparent;
		border-radius: 8px;
		background: none;
		text-align: right;
		font-weight: 600;
	}
	.quiet {
		font-weight: 400;
		color: var(--muted);
	}
	input:hover {
		border-color: var(--line);
	}
	input:focus {
		outline: none;
		border-color: var(--text);
		background: var(--bg);
		color: var(--text);
	}
	.bad {
		border-color: var(--down);
	}
	.locked,
	.locked:hover,
	.locked:focus {
		border-color: transparent;
		background: none;
		cursor: default;
	}
</style>
