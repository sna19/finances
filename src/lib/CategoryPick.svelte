<script lang="ts" module>
	import type { Category } from './frame.js';

	/** the categories made from a picker while the screen is open: every picker knows them before its screen reloads */
	const made = $state<Category[]>([]);
</script>

<script lang="ts">
	import { tick } from 'svelte';
	import Check from '@lucide/svelte/icons/check';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import Plus from '@lucide/svelte/icons/plus';
	import Search from '@lucide/svelte/icons/search';
	import Sheet from './Sheet.svelte';
	import { portal } from './portal.js';
	import { t } from './i18n.svelte.js';
	import { api } from './ui.svelte.js';

	/**
	 * A category picked in one tap (one widget everywhere — a record of the journal, a merchant of a statement, a rule,
	 * a standing order): the likely ones stand as buttons — a hint first, then the ones used lately. The rest are in a
	 * sheet: found by a word, or jumped to by their group (the owner: «важно быстро найти нужную категорию, а не
	 * скролить без конца»); one not there is made on the spot, under its group, and picked.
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

	const all = $derived([...categories, ...made.filter((m) => !categories.some((c) => c.id === m.id))]);
	const live = $derived(all.filter((c) => !c.archived || c.id === value));
	const groups = $derived(live.filter((c) => c.isGroup).map((g) => ({ g, items: live.filter((c) => !c.isGroup && c.parentId === g.id) })));
	const loose = $derived(live.filter((c) => !c.isGroup && c.parentId === null));
	const groupName = (c: Category) => (c.parentId !== null ? (all.find((g) => g.id === c.parentId)?.name ?? '') : '');
	const likely = (n: number) =>
		[...new Set(quick.filter((id): id is number => id !== null))]
			.map((id) => live.find((c) => c.id === id && !c.isGroup))
			.filter((c): c is Category => !!c)
			.slice(0, n);
	const buttons = $derived(likely(max));
	const current = $derived(all.find((c) => c.id === value) ?? null);

	let open = $state(false);
	let q = $state('');
	let list = $state<HTMLElement | null>(null);
	let topH = $state(0);
	let search = $state<HTMLInputElement | null>(null);
	/** the group jumped to last: a new category goes under it */
	let into = $state<number | null>(null);
	let making = $state(false);
	let name = $state('');
	let problem = $state<string | null>(null);
	let busy = $state(false);

	const words = $derived(q.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean));
	const found = $derived(
		words.length ? live.filter((c) => !c.isGroup && words.every((w) => `${c.name} ${groupName(c)}`.toLocaleLowerCase().includes(w))) : []
	);

	async function show() {
		open = true;
		q = '';
		making = false;
		problem = null;
		into = current?.parentId ?? null;
		await tick();
		search?.focus();
		if (current) list?.querySelector(`[data-id="${current.id}"]`)?.scrollIntoView({ block: 'center' });
	}
	function pick(id: number) {
		open = false;
		onPick(id);
	}
	function jump(g: number | null) {
		q = '';
		into = g;
		tick().then(() => list?.querySelector(`[data-group="${g ?? 'none'}"]`)?.scrollIntoView({ block: 'start', behavior: 'smooth' }));
	}
	let nameInput = $state<HTMLInputElement | null>(null);
	async function startMaking() {
		making = true;
		name = q.trim();
		// the group of the best match, when nothing was jumped to
		if (into === null && found[0]) into = found[0].parentId;
		problem = null;
		await tick();
		nameInput?.focus();
	}
	async function make(e: SubmitEvent) {
		e.preventDefault();
		if (!name.trim()) return;
		busy = true;
		try {
			const r = (await api('/api/categories', { name: name.trim(), parentId: into })) as { id: number; categories: Category[] };
			const c = r.categories.find((x) => x.id === r.id);
			if (c) made.push(c);
			pick(r.id);
		} catch (err) {
			problem = (err as Error).message;
		} finally {
			busy = false;
		}
	}
</script>

{#snippet row(c: Category, withGroup = false)}
	<li>
		<button type="button" class="row" class:on={c.id === value} data-id={c.id} onclick={() => pick(c.id)}>
			<span>{c.name}{#if withGroup && groupName(c)}<small>{` · ${groupName(c)}`}</small>{/if}</span>
			{#if c.id === value}<Check size={16} />{/if}
		</button>
	</li>
{/snippet}

{#if buttons.length}
	<div class="quick">
		{#each buttons as c (c.id)}<button type="button" class:on={value === c.id} aria-pressed={value === c.id} onclick={() => onPick(c.id)}>{c.name}</button>{/each}
	</div>
{/if}
<div class="fieldrow">
	<button type="button" class="field" aria-haspopup="dialog" aria-label="{label}: {current?.name ?? t('exp.pick')}" onclick={show}>
		<span class:none={!current}>{current ? current.name : t('exp.pick')}{#if current && groupName(current)}<small>{` · ${groupName(current)}`}</small>{/if}</span>
		<ChevronDown size={18} />
	</button>
	<!-- the owner: «если категории нету… хочу таковую быстро создать, чтобы не бегать» — one tap to the new one's form -->
	<button type="button" class="icon" aria-haspopup="dialog" aria-label={t('pick.new')} title={t('pick.new')} onclick={() => show().then(startMaking)}><Plus size={18} /></button>
</div>

{#if open}
	<div use:portal>
		<Sheet title={label} onClose={() => (open = false)}>
			<div class="top" bind:clientHeight={topH}>
				<div class="find">
					<label class="search"><Search size={16} /><input bind:this={search} type="search" placeholder={t('pick.search')} aria-label={t('pick.search')} bind:value={q} oninput={() => (making = false)} /></label>
					<button type="button" class="icon" class:on={making} aria-label={t('pick.new')} title={t('pick.new')} aria-expanded={making} onclick={() => (making ? (making = false) : startMaking())}><Plus size={18} /></button>
				</div>
				{#if !words.length && groups.length}
					<div class="jump" role="group" aria-label={t('pick.groups')}>
						{#each groups as x (x.g.id)}<button type="button" class:on={into === x.g.id} onclick={() => jump(x.g.id)}>{x.g.name}</button>{/each}
						{#if loose.length}<button type="button" class:on={into === null} onclick={() => jump(null)}>{t('cat.nogroup')}</button>{/if}
					</div>
				{/if}
			</div>
			{#if making}
				<form class="make" onsubmit={make}>
					<span class="sect">{t('pick.new')}</span>
					<input bind:this={nameInput} bind:value={name} maxlength="80" placeholder={t('pick.new.name')} aria-label={t('pick.new.name')} />
					<select bind:value={into} aria-label={t('pick.new.group')}>
						<option value={null}>{t('cat.nogroup')}</option>
						{#each groups as x (x.g.id)}<option value={x.g.id}>{x.g.name}</option>{/each}
					</select>
					{#if problem}<p class="error" role="alert">{problem}</p>{/if}
					<button type="submit" class="primary" disabled={busy || !name.trim()}><Plus size={16} /> {t('pick.new.do')}</button>
				</form>
			{/if}
			{#if !words.length}
				{@const rec = likely(8)}
				{#if rec.length}
					<div class="sect">{t('pick.likely')}</div>
					<div class="quick">{#each rec as c (c.id)}<button type="button" class:on={value === c.id} onclick={() => pick(c.id)}>{c.name}</button>{/each}</div>
				{/if}
			{/if}

			<div class="list" bind:this={list} style:--top="{topH}px">
				{#if words.length}
					<ul>{#each found as c (c.id)}{@render row(c, true)}{/each}</ul>
					{#if !found.length && !making}
						<p class="none">{t('pick.nothing')}</p>
						<button type="button" class="add" onclick={startMaking}><Plus size={16} /> {t('pick.new')} «{q.trim()}»</button>
					{/if}
				{:else}
					{#each groups as x (x.g.id)}
						<h5 data-group={x.g.id}>{x.g.name}</h5>
						<ul>{#each x.items as c (c.id)}{@render row(c)}{/each}</ul>
					{/each}
					{#if loose.length}
						<h5 data-group="none">{t('cat.nogroup')}</h5>
						<ul>{#each loose as c (c.id)}{@render row(c)}{/each}</ul>
					{/if}
				{/if}
			</div>

		</Sheet>
	</div>
{/if}

<style>
	.quick,
	.jump {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
	}
	.quick button,
	.jump button {
		min-height: 34px;
		padding: 0 12px;
		border: 1px solid var(--line);
		border-radius: 999px;
		background: var(--bg);
		color: inherit;
		font-size: 14px;
		cursor: pointer;
	}
	.top {
		position: sticky;
		top: -4px;
		z-index: 2;
		display: grid;
		gap: 8px;
		padding-block: 4px;
		background: var(--surface);
	}
	/* the groups in one line, scrolled sideways: the list keeps the screen */
	.jump {
		flex-wrap: nowrap;
		overflow-x: auto;
		scrollbar-width: none;
	}
	.jump button {
		flex: none;
		white-space: nowrap;
		min-height: 30px;
		font-size: 13px;
		background: var(--surface-2);
		border-color: transparent;
	}
	.quick button.on,
	.jump button.on {
		border-color: var(--text);
		background: var(--text);
		color: var(--bg);
		font-weight: 600;
	}
	.fieldrow {
		display: flex;
		gap: 6px;
	}
	.fieldrow .field {
		flex: 1;
		min-width: 0;
	}
	.field {
		box-sizing: border-box;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		width: 100%;
		min-height: 42px;
		padding: 0 10px;
		border: 1px solid var(--line);
		border-radius: 10px;
		background: var(--bg);
		color: inherit;
		font-size: 16px;
		text-align: start;
		cursor: pointer;
	}
	.field span {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.field .none {
		color: var(--muted);
	}
	small {
		color: var(--muted);
		font-size: 13px;
	}
	.find {
		display: flex;
		gap: 6px;
	}
	.icon {
		flex: none;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 44px;
		border: 1px solid var(--line);
		border-radius: 10px;
		background: var(--bg);
		color: inherit;
		cursor: pointer;
	}
	.icon.on {
		border-color: var(--text);
		background: var(--text);
		color: var(--bg);
	}
	.search {
		flex: 1;
		display: flex;
		align-items: center;
		gap: 6px;
		padding-inline: 10px;
		border: 1px solid var(--line);
		border-radius: 10px;
		background: var(--bg);
	}
	.search input {
		flex: 1;
		min-width: 0;
		min-height: 42px;
		border: none;
		background: none;
		color: inherit;
		font-size: 16px;
		outline: none;
	}
	.sect {
		font-size: 12px;
		color: var(--muted);
	}
	/* the sheet scrolls as a column: its parts keep their height, not squeezed over each other */
	.top,
	.list,
	.quick,
	.make,
	.add {
		flex-shrink: 0;
	}
	h5 {
		position: sticky;
		top: calc(var(--top) - 4px);
		margin: 10px 0 0;
		padding: 6px 0 4px;
		background: var(--surface);
		font-size: 13px;
		color: var(--muted);
		scroll-margin-top: var(--top);
	}
	ul {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		width: 100%;
		min-height: 44px;
		padding: 0 4px;
		border: none;
		border-top: 1px solid var(--line);
		background: none;
		color: inherit;
		font-size: 15px;
		text-align: start;
		cursor: pointer;
	}
	.row.on {
		font-weight: 700;
	}
	.none {
		margin: 8px 0;
		color: var(--muted);
	}
	.add {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		align-self: flex-start;
		min-height: 40px;
		padding: 0 14px;
		border: 1px dashed var(--line);
		border-radius: 999px;
		background: none;
		color: inherit;
		font-size: 14px;
		cursor: pointer;
	}
	.make {
		display: grid;
		gap: 8px;
		padding: 10px;
		border-radius: 10px;
		background: var(--surface-2);
	}
	.make input,
	.make select {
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
	.primary {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 6px;
		min-height: 44px;
		border: none;
		border-radius: 12px;
		background: var(--accent);
		color: var(--accent-text);
		font-size: 15px;
		font-weight: 700;
		cursor: pointer;
	}
	.primary:disabled {
		opacity: 0.5;
	}
	.error {
		margin: 0;
		color: var(--down);
	}
</style>
