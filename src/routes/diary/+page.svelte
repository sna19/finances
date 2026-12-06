<script lang="ts">
	import Archive from '@lucide/svelte/icons/archive';
	import Check from '@lucide/svelte/icons/check';
	import Pencil from '@lucide/svelte/icons/pencil';
	import Plus from '@lucide/svelte/icons/plus';
	import Reply from '@lucide/svelte/icons/reply';
	import Search from '@lucide/svelte/icons/search';
	import SlidersHorizontal from '@lucide/svelte/icons/sliders-horizontal';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import Undo2 from '@lucide/svelte/icons/undo-2';
	import HelpIcon from '#lib/help/HelpIcon.svelte';
	import ViewSwitch from '#lib/ViewSwitch.svelte';
	import { DIARY_KINDS, isTask, type DiaryEntry, type DiaryKind } from '#lib/diary.js';
	import { diary, loadMarks, openDiary } from '#lib/diary.svelte.js';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import X from '@lucide/svelte/icons/x';
	import { colorOf } from '#lib/palette.js';
	import { i18n, monthName, t } from '#lib/i18n.svelte.js';
	import { api, ui } from '#lib/ui.svelte.js';

	/**
	 * The diary — the app's first screen (owner 5.12.2026: «сделай точно такой же дневник, как в инвестициях; дневник
	 * на первом месте; личные записи, или расход / категория / группа, которую нужно рассмотреть, проверить или
	 * решить»). On top — what waits for a look, a check or a decision; under it — the threads, the one spoken in
	 * last first. An entry may be about a category, a group, an expense, a future expense or a month, and leads there.
	 */
	interface Person {
		id: number;
		name: string;
		color: string;
	}
	interface Cat {
		id: number;
		parentId: number | null;
		isGroup: number | boolean;
		name: string;
	}
	let data = $state<{ entries: DiaryEntry[]; open: number; people: Person[]; categories: Cat[]; goals: { id: number; name: string }[] } | null>(null);
	let problem = $state<string | null>(null);
	let q = $state('');
	let kind = $state<DiaryKind | ''>('');
	let onlyOpen = $state(false);
	let archived = $state(false);
	let panel = $state(false);
	/** one thing's marks and words (6.12.2026): «/diary?subject=category:12@2026-11» — from a mark's composer */
	const subject = $derived(page.url.searchParams.get('subject') ?? '');
	let subjectLabel = $state<string | null>(null);
	$effect(() => {
		const s = subject;
		subjectLabel = null;
		if (s) void api(`/api/diary?label=${encodeURIComponent(s)}`).then((r: { label: string } | null) => (subjectLabel = r?.label ?? s), () => (subjectLabel = s));
	});
	const filter = () => ({ q, kind, open: onlyOpen ? '1' : '', archived: archived ? '1' : '', subject });
	async function load() {
		try {
			data = await api(`/api/diary?${new URLSearchParams(filter())}`);
			problem = null;
		} catch (e) {
			problem = (e as Error).message;
		}
	}
	async function act(body: Record<string, unknown>) {
		try {
			data = await api('/api/diary', { ...body, filter: filter() });
			problem = null;
			void loadMarks();
		} catch (e) {
			problem = (e as Error).message;
		}
	}
	// read at first, and again whenever the diary changes anywhere (the composer saved something)
	$effect(() => {
		void diary.version;
		void subject;
		void load();
	});
	let typing: ReturnType<typeof setTimeout> | undefined;
	const onSearch = () => (clearTimeout(typing), (typing = setTimeout(load, 250)));

	const person = (id: number | null) => data?.people.find((p) => p.id === id);
	const tint = (p: Person | undefined) => (p ? colorOf(p.color)[ui.dark ? 'dark' : 'light'] : 'var(--muted)');
	/** by whose word: the view chosen — one of the two, or everything (the family's own entries are always shown) */
	const mine = (e: DiaryEntry) => ui.view === 'all' || e.personId === null || e.personId === ui.view;
	const shown = $derived((data?.entries ?? []).filter(mine));
	const waits = (e: DiaryEntry) => isTask(e.kind) && !e.doneAt && !e.archivedAt;
	const waiting = $derived(shown.filter(waits));
	// what an entry can be about, to choose from in the composer
	const subjects = $derived.by(() => {
		if (!data) return [];
		const groups = data.categories.filter((c) => c.parentId === null);
		const cats = groups.flatMap((g) => [{ value: `category:${g.id}`, label: g.name }, ...data!.categories.filter((c) => c.parentId === g.id).map((c) => ({ value: `category:${c.id}`, label: `${g.name} › ${c.name}` }))]);
		return [
			{ group: t('diary.sub.month'), items: [{ value: `month:${ui.now}`, label: monthName(ui.now) }] },
			...(cats.length ? [{ group: t('diary.sub.category'), items: cats }] : []),
			...(data.goals.length ? [{ group: t('diary.sub.goal'), items: data.goals.map((g) => ({ value: `goal:${g.id}`, label: g.name })) }] : [])
		];
	});
	// the composer (one for the app, in the layout) offers them where it is opened without a subject
	$effect(() => {
		diary.options = subjects;
	});
	const days = $derived.by(() => {
		const out: { day: string; items: DiaryEntry[] }[] = [];
		for (const e of shown) {
			const d = new Date(e.lastAt).toLocaleDateString('sv-SE');
			if (out.at(-1)?.day === d) out.at(-1)!.items.push(e);
			else out.push({ day: d, items: [e] });
		}
		return out;
	});
	const dayName = (d: string) => {
		const today = new Date().toLocaleDateString('sv-SE');
		const y = new Date(Date.now() - 86_400_000).toLocaleDateString('sv-SE');
		return d === today ? t('diary.today') : d === y ? t('diary.yesterday') : new Intl.DateTimeFormat(i18n.locale, { weekday: 'short', day: 'numeric', month: 'long' }).format(new Date(`${d}T12:00:00`));
	};
	const time = (s: string) => new Intl.DateTimeFormat(i18n.locale, { hour: '2-digit', minute: '2-digit' }).format(new Date(s));
	const shortDay = (s: string) => new Intl.DateTimeFormat(i18n.locale, { day: 'numeric', month: 'short' }).format(new Date(s));
	const active = $derived((kind ? 1 : 0) + (onlyOpen ? 1 : 0));
	let removing = $state<number | null>(null);
</script>

{#snippet actions(e: DiaryEntry, root: boolean)}
	<footer>
		{#if e.archivedAt}
			{#if root}
				<button class="ib" aria-label={t('diary.restore')} title={t('diary.restore')} onclick={() => act({ action: 'archive', id: e.id, on: false })}><Undo2 size={18} /></button>
				<button class="ib danger" aria-label={t('diary.delete')} title={t('diary.delete')} onclick={() => (removing = removing === e.id ? null : e.id)}><Trash2 size={18} /></button>
			{/if}
		{:else}
			{#if isTask(e.kind)}
				<button class="ib" class:on={!!e.doneAt} aria-pressed={!!e.doneAt} aria-label={e.doneAt ? t('diary.reopen') : t('diary.done')} title={e.doneAt ? t('diary.reopen') : t('diary.done')} onclick={() => act({ action: 'done', id: e.id, done: !e.doneAt })}><Check size={18} /></button>
			{/if}
			{#if root}<button class="ib" aria-label={t('diary.answer')} title={t('diary.answer')} onclick={() => openDiary({ parentId: e.id })}><Reply size={18} /></button>{/if}
			<button class="ib" aria-label={t('diary.edit')} title={t('diary.edit')} onclick={() => openDiary({ id: e.id, parentId: root ? null : e.parentId, kind: e.kind, body: e.body, subject: e.subject, label: e.subjectLabel })}><Pencil size={18} /></button>
			{#if root}<button class="ib" aria-label={t('diary.archive')} title={t('diary.archive')} onclick={() => act({ action: 'archive', id: e.id, on: true })}><Archive size={18} /></button>{/if}
		{/if}
	</footer>
{/snippet}

{#snippet entry(e: DiaryEntry, root: boolean)}
	<article class="entry" class:reply={!root} class:archived={!!e.archivedAt} class:done={!!e.doneAt}>
		<header>
			{#if root || isTask(e.kind)}<span class="kind k-{e.kind}">{t(`diary.kind.${e.kind}`)}</span>{/if}
			{#if e.doneAt}<span class="flag ok">{t('diary.isDone')}</span>{/if}
			{#if e.archivedAt && root}<span class="flag">{t('diary.inArchive')}</span>{/if}
			{#if e.personId}<span class="who"><i style:--c={tint(person(e.personId))}></i>{person(e.personId)?.name}</span>{/if}
			<span class="when">{root ? time(e.createdAt) : `${shortDay(e.createdAt)}, ${time(e.createdAt)}`}{#if e.updatedAt} · {t('diary.edited')}{/if}</span>
		</header>
		<!-- eslint-disable-next-line svelte/no-at-html-tags — a few plain tags, cleaned on the server (lib/rich.ts) -->
		<div class="body">{@html e.body}</div>
		{#if root && e.subject}
			{#if e.subjectHref}<a class="about" href={e.subjectHref}>{e.subjectLabel} →</a>{:else}<span class="about gone" title={t('diary.gone')}>{e.subjectLabel}</span>{/if}
		{/if}
		{@render actions(e, root)}
		{#if removing === e.id}
			<p class="del">{t('diary.delete.ask')} <button class="danger-btn" onclick={() => act({ action: 'delete', id: e.id }).then(() => (removing = null))}>{t('diary.delete')}</button></p>
		{/if}
		{#if root && e.answers.length}
			<div class="answers">{#each e.answers as a (a.id)}{@render entry(a, false)}{/each}</div>
		{/if}
	</article>
{/snippet}

<div class="head">
	<h1>{t('nav.diary')} <HelpIcon topic="diary.screen" /></h1>
	<p class="remind">{t('diary.remind')}</p>
</div>
{#if problem}<p class="error" role="alert">{problem}</p>{/if}

{#if data}
	<ViewSwitch people={data.people} />

	{#if waiting.length}
		<section class="card waits" aria-label={t('diary.waits')}>
			<h2>{t('diary.waits')} <small>{waiting.length}</small></h2>
			<ul>
				{#each waiting as e (e.id)}
					<li>
						<button class="tick" aria-label={t('diary.done')} title={t('diary.done')} onclick={() => act({ action: 'done', id: e.id, done: true })}></button>
						<span class="wtext"><span class="kind k-{e.kind}">{t(`diary.kind.${e.kind}`)}</span> <span class="wbody">{@html e.body}</span>{#if e.subjectLabel}{#if e.subjectHref}<a class="about" href={e.subjectHref}>{e.subjectLabel} →</a>{:else}<span class="about gone">{e.subjectLabel}</span>{/if}{/if}</span>
					</li>
				{/each}
			</ul>
		</section>
	{/if}

	<div class="bar">
		<label class="search"><Search size={16} /><input type="search" bind:value={q} oninput={onSearch} placeholder={t('diary.search')} aria-label={t('diary.search')} /></label>
		<button class="filt" class:on={panel || active > 0 || archived} aria-expanded={panel} aria-label={t('diary.filters')} title={t('diary.filters')} onclick={() => (panel = !panel)}><SlidersHorizontal size={18} />{#if active}<b>{active}</b>{/if}</button>
		<button class="write" onclick={() => openDiary()}><Plus size={16} /> {t('diary.write')}</button>
	</div>
	{#if subject}
		<p class="only"><span>{t('mark.only')}:</span> <button onclick={() => goto('/diary')} aria-label="{t('mark.only.drop')}: {subjectLabel ?? ''}" title={t('mark.only.drop')}><bdi>{subjectLabel ?? '…'}</bdi> <X size={13} /></button></p>
	{/if}
	{#if panel}
		<div class="chips" role="radiogroup" aria-label={t('diary.kind')}>
			<button role="radio" aria-checked={!kind} class:on={!kind} onclick={() => ((kind = ''), load())}>{t('diary.all')}</button>
			{#each DIARY_KINDS as k (k)}
				<button role="radio" aria-checked={kind === k} class:on={kind === k} onclick={() => ((kind = kind === k ? '' : k), load())}>{t(`diary.kind.${k}`)}</button>
			{/each}
		</div>
		<label class="check"><input type="checkbox" bind:checked={onlyOpen} onchange={load} /> {t('diary.onlyOpen')}</label>
		<label class="check"><input type="checkbox" bind:checked={archived} onchange={load} /> {t('diary.showArchive')}</label>
	{/if}

	{#if !shown.length}
		<p class="note">{q.trim() || kind || onlyOpen || subject ? t('diary.none') : t('diary.empty')}</p>
	{/if}
	{#each days as d (d.day)}
		<h3 class="day">{dayName(d.day)}</h3>
		{#each d.items as e (e.id)}{@render entry(e, true)}{/each}
	{/each}
{/if}


<style>
	.only {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px;
		margin: 0 0 10px;
		font-size: 13px;
		color: var(--muted);
	}
	.only button {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		min-height: 32px;
		padding: 0 10px;
		border: 1px solid var(--line);
		border-radius: 16px;
		background: var(--surface);
		color: var(--text);
		font: inherit;
		cursor: pointer;
	}
	.head {
		margin-bottom: 12px;
	}
	h1 {
		display: flex;
		align-items: center;
		gap: 8px;
		margin: 0;
		font-size: 26px;
	}
	.remind {
		margin: 2px 0 0;
		font-size: 13px;
		font-style: italic;
		color: var(--muted);
	}
	.card {
		max-width: 620px;
		box-sizing: border-box;
		margin-bottom: 12px;
		padding: 12px 14px;
		border-radius: var(--r);
		background: var(--surface);
	}
	.waits {
		border-inline-start: 4px solid var(--accent);
	}
	.waits h2 {
		margin: 0 0 6px;
		font-size: 17px;
	}
	.waits h2 small {
		font-weight: 400;
		color: var(--muted);
	}
	.waits ul {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.waits li {
		display: flex;
		align-items: flex-start;
		gap: 10px;
		padding: 8px 0;
		border-top: 1px solid var(--line);
	}
	.tick {
		flex: none;
		width: 24px;
		height: 24px;
		margin-top: 1px;
		border: 2px solid var(--muted);
		border-radius: 6px;
		background: none;
		cursor: pointer;
	}
	.wtext {
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.wbody :global(p) {
		display: inline;
		margin: 0;
	}
	.bar {
		max-width: 620px;
		display: flex;
		gap: 6px;
		margin-bottom: 8px;
	}
	.search {
		flex: 1;
		min-width: 0;
		display: flex;
		align-items: center;
		gap: 6px;
		min-height: 42px;
		padding: 0 10px;
		border: 1px solid var(--line);
		border-radius: var(--r);
		background: var(--surface);
		color: var(--muted);
	}
	.search input {
		flex: 1;
		min-width: 0;
		border: none;
		background: none;
		color: var(--text);
		font-size: 16px;
		outline: none;
	}
	.filt,
	.write {
		flex: none;
		display: inline-flex;
		align-items: center;
		gap: 4px;
		min-height: 42px;
		padding: 0 12px;
		border: 1px solid var(--line);
		border-radius: var(--r);
		background: var(--surface);
		color: inherit;
		cursor: pointer;
	}
	.filt.on {
		border-color: var(--text);
	}
	.write {
		border: none;
		background: var(--accent);
		color: var(--accent-text);
		font-weight: 700;
	}
	.chips {
		max-width: 620px;
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		margin-bottom: 6px;
	}
	.chips button {
		min-height: 34px;
		padding: 0 12px;
		border: 1px solid var(--line);
		border-radius: 999px;
		background: var(--surface);
		color: inherit;
		font-size: 14px;
		cursor: pointer;
	}
	.chips button.on {
		border-color: var(--text);
		background: var(--text);
		color: var(--bg);
		font-weight: 600;
	}
	.check {
		display: flex;
		align-items: center;
		gap: 8px;
		min-height: 32px;
		font-size: 14px;
	}
	.day {
		margin: 16px 0 8px;
		font-size: 14px;
		font-weight: 600;
		color: var(--muted);
	}
	.day::first-letter {
		text-transform: uppercase;
	}
	.entry {
		max-width: 620px;
		box-sizing: border-box;
		display: flex;
		flex-direction: column;
		gap: 6px;
		margin-bottom: 8px;
		padding: 12px 14px;
		border-radius: var(--r);
		background: var(--surface);
	}
	.entry.reply {
		margin: 0;
		padding: 8px 0 8px 12px;
		border-radius: 0;
		border-inline-start: 3px solid var(--line);
		background: none;
	}
	.entry header {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 4px 8px;
		font-size: 13px;
		color: var(--muted);
	}
	.kind {
		padding: 1px 8px;
		border-radius: 999px;
		background: var(--surface-2);
		color: var(--text);
		font-size: 12px;
		font-weight: 600;
		white-space: nowrap;
	}
	.k-review {
		background: #dbeafe;
		color: #1e3a8a;
	}
	.k-check {
		background: #fef3c7;
		color: #78350f;
	}
	.k-decide {
		background: #fde2e2;
		color: #7f1d1d;
	}
	.flag {
		padding: 1px 8px;
		border: 1px dashed var(--muted);
		border-radius: 999px;
		font-size: 12px;
	}
	.flag.ok {
		border: 1px solid var(--up);
		color: var(--up);
	}
	.who {
		display: inline-flex;
		align-items: center;
		gap: 4px;
	}
	.who i {
		width: 8px;
		height: 8px;
		border-radius: 50%;
		background: var(--c);
	}
	.body {
		overflow-wrap: anywhere;
		line-height: 1.4;
	}
	.body :global(p) {
		margin: 0 0 4px;
	}
	.body :global(ul),
	.body :global(ol) {
		margin: 4px 0;
		padding-inline-start: 20px;
	}
	.entry.done > .body {
		color: var(--muted);
	}
	.about {
		align-self: flex-start;
		display: inline-block;
		padding: 2px 10px;
		border: 1px solid var(--line);
		border-radius: 999px;
		color: inherit;
		font-size: 13px;
		text-decoration: none;
	}
	.wtext .about {
		margin-inline-start: 6px;
	}
	.about.gone {
		border-style: dashed;
		color: var(--muted);
	}
	/* an archived entry is grey; its way back stays in full colour */
	.entry.archived > :not(footer):not(.del) {
		opacity: 0.55;
		filter: grayscale(1);
	}
	footer {
		display: flex;
		gap: 2px;
		margin-inline-start: -8px;
	}
	.ib {
		display: inline-grid;
		place-items: center;
		width: 36px;
		height: 34px;
		padding: 0;
		border: none;
		border-radius: 8px;
		background: none;
		color: var(--muted);
		cursor: pointer;
	}
	.ib.on {
		color: var(--up);
	}
	.ib.danger {
		color: var(--down);
	}
	.answers {
		display: flex;
		flex-direction: column;
		margin-top: 4px;
	}
	.del {
		margin: 0;
		font-size: 14px;
	}
	.danger-btn {
		min-height: 34px;
		padding: 0 12px;
		border: 1px solid var(--down);
		border-radius: 999px;
		background: none;
		color: var(--down);
		cursor: pointer;
	}
	.note {
		max-width: 620px;
		color: var(--muted);
	}
	.error {
		color: var(--down);
	}
	@media (prefers-color-scheme: dark) {
		.k-review {
			background: #1e3a5f;
			color: #dbeafe;
		}
		.k-check {
			background: #5a4310;
			color: #fef3c7;
		}
		.k-decide {
			background: #5f1f1f;
			color: #fde2e2;
		}
	}
</style>
