<script lang="ts">
	import { fmt, isSum } from './money.js';
	import { i18n } from './i18n.svelte.js';

	/**
	 * An amount typed as in the spreadsheet: a number or a sum («330+300»). At rest the field shows the value;
	 * entered, it shows what was typed. Enter goes down its column (`col`).
	 */
	interface Props {
		value: number | null;
		expr: string | null;
		label: string;
		col: string;
		onCommit: (text: string) => Promise<string | null>;
		quiet?: boolean;
	}
	let { value, expr, label, col, onCommit, quiet = false }: Props = $props();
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

<input
	class="num"
	class:bad={!!error}
	class:quiet
	data-col={col}
	inputmode="text"
	autocomplete="off"
	placeholder="—"
	aria-label={label}
	aria-invalid={!!error}
	title={error ?? (isSum(expr) ? `= ${expr}` : undefined)}
	value={focused ? draft : fmt(value, i18n.locale)}
	onfocus={(e) => {
		draft = expr ?? '';
		focused = true;
		e.currentTarget.value = draft;
		e.currentTarget.select();
	}}
	oninput={(e) => (draft = e.currentTarget.value)}
	onblur={commit}
	onkeydown={key}
/>

<style>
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
</style>
