<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { replaceState } from '$app/navigation';
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import FileUp from '@lucide/svelte/icons/file-up';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
	import Check from '@lucide/svelte/icons/check';
	import Undo2 from '@lucide/svelte/icons/undo-2';
	import BookOpen from '@lucide/svelte/icons/book-open';
	import Repeat from '@lucide/svelte/icons/repeat';
	import CalendarClock from '@lucide/svelte/icons/calendar-clock';
	import Columns3 from '@lucide/svelte/icons/columns-3';
	import Search from '@lucide/svelte/icons/search';
	import SlidersHorizontal from '@lucide/svelte/icons/sliders-horizontal';
	import X from '@lucide/svelte/icons/x';
	import HelpIcon from '#lib/help/HelpIcon.svelte';
	import Money from '#lib/Money.svelte';
	import MonthNav from '#lib/MonthNav.svelte';
	import Sheet from '#lib/Sheet.svelte';
	import CategoryPick from '#lib/CategoryPick.svelte';
	import BulkBar from '#lib/BulkBar.svelte';
	import SkipForward from '@lucide/svelte/icons/skip-forward';
	import DecideSheet from '#lib/statements/DecideSheet.svelte';
	import Wizard from '#lib/statements/Wizard.svelte';
	import { day, foreign, groupBy } from '#lib/statements/view.js';
	import { foldable } from '#lib/fold.js';
	import { api, ui } from '#lib/ui.svelte.js';
	import { fmt, isMonth } from '#lib/money.js';
	import { colorOf } from '#lib/palette.js';
	import { count, i18n, monthName, t } from '#lib/i18n.svelte.js';
	import { billOf, type Row } from '#lib/statements.js';
	import type { Screen } from '#lib/server/statements.js';
	import type { Mapping } from '#lib/import/statement.js';

	/**
	 * The month's statements (6.12.2026, the spec «Финансы — конец месяца», stage 1): the cards' files go in at once,
	 * the app lays out every line, shows where it stands and asks only what it cannot know; «Записать» turns the lines
	 * ready into the month's records. A file is read and forgotten; the preview is kept on the server and goes on
	 * from any device.
	 */
	const fromUrl = page.url.searchParams.get('m');
	let month = $state(isMonth(fromUrl) ? fromUrl : ui.month);
	let data = $state<Screen | null>(null);
	let problem = $state<string | null>(null);
	let busy = $state(false);
	let loading = $state<string[]>([]);
	let toast = $state<string | null>(null);
	let dragging = $state(false);
	/** the files of this visit, kept to read again after their columns are described */
	const picked = new Map<string, File>();

	let deciding = $state<{ rows: Row[]; single: boolean } | null>(null);
	let wizard = $state<{ file: string; sheet: string; sample: string[][] } | null>(null);
	let undoing = $state(false);
	let keepRules = $state(true);
	/** a card's answer: an account (null — not chosen yet, '' — a new one) */
	let cardForm = $state<Record<string, { accountId: number | '' | null; name: string; personId: number | null; joint: boolean }>>({});

	/**
	 * Find a line fast (the owner 6.12.2026: «могу ли я найти быстро нужный расход? по карточке? по категории? по
	 * принадлежности к человеку?»): a word of the merchant, the note or the category, and a card, a person, a
	 * category — every part of the screen shows only what is found, its groups open.
	 */
	let q = $state('');
	let fCard = $state<string | null>(null);
	let fPerson = $state<number | null>(null);
	let fCat = $state<number | null>(null);
	let filtersOpen = $state(false);
	const nFilters = $derived((fCard !== null ? 1 : 0) + (fPerson !== null ? 1 : 0) + (fCat !== null ? 1 : 0));
	const finding = $derived(q.trim() !== '' || nFilters > 0);
	const allRows = $derived(data?.rows ?? []);
	const rows = $derived.by(() => {
		if (!finding) return allRows;
		const w = q.trim().toLocaleLowerCase();
		return allRows.filter(
			(r) =>
				(fCard === null || r.card === fCard) &&
				(fPerson === null || r.personId === fPerson) &&
				(fCat === null || r.categoryId === fCat) &&
				(!w || [r.merchant, r.note, r.ruleNote ?? '', catName(r.categoryId)].some((x) => x.toLocaleLowerCase().includes(w)))
		);
	});
	const usedCats = $derived(
		[...new Set(allRows.map((r) => r.categoryId).filter((x): x is number => x !== null))].map((id) => ({ id, name: catName(id) })).sort((a, b) => a.name.localeCompare(b.name, i18n.locale))
	);
	const usedCards = $derived([...new Set(allRows.map((r) => r.card).filter((x): x is string => !!x))].sort());
	function clearFind() {
		q = '';
		fCard = fPerson = fCat = null;
	}
	const of = (k: Row['where']) => rows.filter((r) => r.where === k);
	const decide = $derived(groupBy(of('decide'), (r) => `${r.key}|${r.ask ? r.id : ''}`));
	/** the merchants picked to be answered at once (by the group's key); a merchant answered meanwhile drops out */
	let chosen = $state<string[]>([]);
	let summaryH = $state(0);
	const pickedGroups = $derived(decide.filter((g) => chosen.includes(g.key)));
	const allPicked = $derived(decide.length > 0 && pickedGroups.length === decide.length);
	const togglePick = (k: string) => (chosen = chosen.includes(k) ? chosen.filter((x) => x !== k) : [...chosen, k]);
	async function decidePicked(b: { categoryId: number } | { skip: true }) {
		const items = pickedGroups.map((g) => ({ key: g.rows[0].key, ids: g.rows.map((r) => r.id), ask: g.rows[0].ask }));
		const n = items.length;
		if (!(await act({ action: 'decideMany', items, ...b }))) {
			chosen = [];
			toast = 'skip' in b ? `${t('stm.skip')}: ${n}` : `${catName(b.categoryId)}: ${n}`;
		}
	}
	const conflicts = $derived(of('conflict'));
	const others = $derived(of('other'));
	const unknownCards = $derived((data?.cards ?? []).filter((c) => c.accountId === null));
	const repeats = $derived(of('repeat'));
	const byCategory = $derived(groupBy([...of('month')], (r) => r.categoryId).sort((a, b) => b.sum - a.sum));
	const futures = $derived(rows.filter((r) => r.futures.length && (r.where === 'month' || r.where === 'repeat' || r.where === 'decide' || r.where === 'conflict')));
	const quiet = $derived(rows.filter((r) => ['written', 'known', 'skipped', 'zero'].includes(r.where)));
	const waiting = $derived(['card', 'conflict', 'decide', 'other'].reduce((n, k) => n + (data?.counts[k as Row['where']] ?? 0), 0));
	const catName = (id: number | null) => data?.categories.find((c) => c.id === id)?.name ?? '—';
	const person = (id: number | null) => data?.people.find((p) => p.id === id);
	const tint = (id: number | null) => {
		const p = person(id);
		return p ? colorOf(p.color)[ui.dark ? 'dark' : 'light'] : 'var(--muted)';
	};
	const free = $derived((data?.accounts ?? []).filter((a) => !a.last4));

	async function load() {
		problem = null;
		try {
			data = await api(`/api/statements?m=${month}`);
		} catch (e) {
			problem = (e as Error).message;
		}
	}
	function go(m: string) {
		month = m;
		ui.month = m;
		replaceState(`/statements?m=${m}`, {});
		load();
	}
	async function act(body: Record<string, unknown>): Promise<string | null> {
		busy = true;
		try {
			const r = await api('/api/statements', { month, ...body });
			data = r.screen;
			return null;
		} catch (e) {
			return (problem = (e as Error).message);
		} finally {
			busy = false;
		}
	}

	async function upload(files: File[]) {
		problem = null;
		for (const f of files) {
			picked.set(f.name, f);
			loading = [...loading, f.name];
			try {
				const r = await fetch(`/api/statements?m=${month}&file=${encodeURIComponent(f.name)}`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: f });
				const j = await r.json().catch(() => ({}));
				if (!r.ok) problem = `${f.name}: ${j.message ?? t('stm.unreadable')}`;
				else data = j.screen;
			} catch {
				problem = t('stm.offline');
			}
			loading = loading.filter((n) => n !== f.name);
		}
	}
	const onPick = (e: Event & { currentTarget: HTMLInputElement }) => {
		const files = [...(e.currentTarget.files ?? [])];
		e.currentTarget.value = '';
		upload(files);
	};
	function onDrop(e: DragEvent) {
		e.preventDefault();
		dragging = false;
		upload([...(e.dataTransfer?.files ?? [])].filter((f) => /\.xlsx$/i.test(f.name)));
	}
	async function saveFormat(signature: string, format: { head: number; map: Mapping }) {
		const err = await act({ action: 'format', signature, format });
		if (err) return err;
		const f = picked.get(wizard!.file);
		if (f) await upload([f]);
		else toast = t('stm.wizard.again');
		return null;
	}
	async function saveCard(card: string) {
		const f = cardForm[card];
		if (f.accountId === null) return;
		const err = f.accountId !== '' ? await act({ action: 'card', card, accountId: f.accountId }) : await act({ action: 'card', card, name: f.name, personId: f.personId, joint: f.joint });
		if (!err) delete cardForm[card];
	}
	// a question for every card not known yet: the account whose name holds its digits is the likely answer
	$effect(() => {
		for (const c of unknownCards) {
			if (!c.card) continue;
			const f = cardForm[c.card];
			const like = free.find((a) => a.name.includes(c.card!))?.id ?? (free.length ? null : '');
			if (!f) cardForm[c.card] = { accountId: like, name: '', personId: data?.people[0]?.id ?? null, joint: false };
			// an account taken by another card meanwhile is no answer any more
			else if (typeof f.accountId === 'number' && !free.some((a) => a.id === f.accountId)) f.accountId = like;
		}
	});

	/** the card's bill into the month's balance: its card line gets what the statement charges */
	async function toBalance(accountId: number) {
		busy = true;
		try {
			await api('/api/lines', { action: 'bills', month, accountId });
			await load();
		} catch (e) {
			problem = (e as Error).message;
		} finally {
			busy = false;
		}
	}
	async function write() {
		const n = data?.ready.n ?? 0;
		const sum = data?.ready.sum ?? 0;
		if (!(await act({ action: 'write' }))) toast = `${t('stm.written')}: ${n} · ${fmt(sum, i18n.locale)} ₪`;
	}
	async function undo() {
		if (!(await act({ action: 'undo', keepRules }))) {
			undoing = false;
			toast = t('stm.undone');
		}
	}
	const saveDecision = (rs: Row[], single: boolean) => async (b: { categoryId: number; always: boolean; ask: boolean; note: string }) => {
		if (rs[0].where === 'written') {
			const r = rs[0];
			const was = catName(r.categoryId);
			const err = await act({ action: 'remap', id: r.id, categoryId: b.categoryId, always: b.always, ask: b.ask, ...(b.note !== (r.ruleNote ?? '') ? { note: b.note } : {}) });
			if (!err && (b.categoryId !== r.categoryId || b.always)) toast = `${r.merchant}: ${was} → ${catName(b.categoryId)}${b.always ? ` · ${t('stm.always')}` : ''}`;
			return err;
		}
		if (single && !b.always) {
			const err = await act({ action: 'row', id: rs[0].id, categoryId: b.categoryId });
			if (err || (b.note === (rs[0].ruleNote ?? '') && b.ask === rs[0].ask)) return err;
			return act({ action: 'decide', key: rs[0].key, categoryId: b.ask ? b.categoryId : null, always: false, ask: b.ask, note: b.note, keepRows: true });
		}
		return act({ action: 'decide', key: rs[0].key, ...b });
	};
	/** a merchant of different kinds (bit: one transfer is a gift, another the rent): asked every time, each line alone */
	const splitRows = (rs: Row[]) => async () => {
		const err = await act({ action: 'decide', key: rs[0].key, categoryId: null, always: false, ask: true });
		if (!err) toast = `${rs[0].merchant}: ${t('stm.split.done')}`;
		return err;
	};
	const skipRows = (rs: Row[]) => async () => {
		for (const r of rs) {
			const err = await act({ action: 'row', id: r.id, decision: 'skip' });
			if (err) return err;
		}
		return null;
	};

	onMount(load);
	$effect(() => {
		if (!toast) return;
		const id = setTimeout(() => (toast = null), 4000);
		return () => clearTimeout(id);
	});
</script>

{#snippet line(r: Row, extra?: import('svelte').Snippet)}
	<li class="line">
		<button class="open" onclick={() => (deciding = { rows: [r], single: true })} disabled={r.where === 'known' || data?.closed}>
			<span class="d num">{day(r.date, i18n.locale)}</span>
			<span class="m">
				<span class="name">{r.merchant}{#if r.part}<span class="tag">{r.part.n}/{r.part.of}</span>{/if}{#if r.kind === 'standing'}<Repeat size={13} aria-label={t('stm.standing')} />{/if}</span>
				{#if (r.where === 'written' || finding) && r.categoryId !== null}<span class="catof">{catName(r.categoryId)}</span>{/if}
				{#if r.note || r.ruleNote || r.orig}<small>{[r.note, r.orig ? `${foreign(r.orig.amount, r.orig.currency)}${r.orig.rate ? ` × ${r.orig.rate}` : ''}` : '', r.ruleNote ? `«${r.ruleNote}»` : ''].filter(Boolean).join(' · ')}</small>{/if}
			</span>
			<span class="a"><Money value={r.amount} /><span class="who" style:--c={tint(r.personId)}>{r.card ? `••${r.card}` : ''}</span></span>
		</button>
		{#if extra}{@render extra()}{/if}
	</li>
{/snippet}

<div class="head">
	<a class="back" href="/categories?m={month}" aria-label={t('nav.frame')} title={t('nav.frame')}><ArrowLeft size={20} class="flip" /></a>
	<h1>{t('stm.title')} <HelpIcon topic="statements.files" /></h1>
	<a class="rules" href="/rules"><BookOpen size={16} /> {t('rules.title')}</a>
</div>
<div class="nav"><MonthNav {month} onGo={go} /></div>
{#if problem}<p class="error" role="alert">{problem}</p>{/if}
{#if toast}<p class="toast" role="status">{toast}</p>{/if}

{#if data}
	{#if data.closed}<p class="note">{t('stm.closed')}</p>{/if}

	<section class="card files" class:drag={dragging} use:foldable={'stm:files'} ondragover={(e) => (e.preventDefault(), (dragging = true))} ondragleave={() => (dragging = false)} ondrop={onDrop} aria-label={t('stm.files')}>
		<h2>{t('stm.files')}</h2>
		{#if !data.closed}
			<label class="pick"><input type="file" accept=".xlsx" multiple onchange={onPick} /><FileUp size={18} /> {t('stm.pick')}</label>
			<p class="hint">{t('stm.pick.hint')}</p>
		{/if}
		{#each loading as n (n)}<p class="loading">{n}…</p>{/each}
		<ul class="files-list">
			{#each data.files as f (f.name)}
				{@const lines = f.sheets.reduce((n, s) => n + s.lines, 0)}
				{@const again = f.sheets.reduce((n, s) => n + s.again, 0)}
				{@const cards = [...new Set(f.sheets.map((s) => s.card).filter(Boolean))]}
				<li class="file">
					<span class="fname"><b>{f.name}</b><small>{cards.map((c) => `••${c}`).join(' ')}{cards.length ? ' · ' : ''}{count(lines, 'stm.ops')}{again ? ` · ${t('stm.again')}: ${again}` : ''}</small></span>
					{#if !data.closed}<button class="icon" aria-label="{t('stm.removeFile')}: {f.name}" title={t('stm.removeFile')} onclick={() => act({ action: 'remove', file: f.name })}><Trash2 size={16} /></button>{/if}
					{#each f.unread as u (u.sheet)}
						<p class="unread"><TriangleAlert size={15} /> {t('stm.unread')}: <bdi>{u.sheet}</bdi> <button onclick={() => (wizard = { file: f.name, sheet: u.sheet, sample: u.sample })}><Columns3 size={15} /> {t('stm.wizard')}</button></p>
					{/each}
				</li>
			{/each}
		</ul>
	</section>

	{#if data.cards.length}
		<section class="card" use:foldable={'stm:cards'} aria-label={t('stm.cards')}>
			<h2>{t('stm.cards')} <HelpIcon topic="statements.cards" /></h2>
			{#each data.cards as c (c.card)}
				<div class="cardrow">
					<span class="cnum" style:--c={tint(c.personId)}>••{c.card ?? '????'}</span>
					<span class="cname">{c.name ?? t('stm.card.unknown')}{#if c.personId}<small>{person(c.personId)?.name}</small>{/if}</span>
					<span class="csum"><Money value={c.sum} /><small>{count(c.n, 'stm.ops')}</small></span>
					<span class="check">
						{#if c.total !== null && c.total !== c.sum}<small class="warn">{t('stm.card.total')}: {fmt(c.total, i18n.locale)}</small>{/if}
						{#if c.accountId !== null}
							{#if c.line === billOf(c)}<small class="ok"><Check size={13} /> {t('stm.card.match')}</small>
							{:else}
								{#if c.line !== null}<small class="warn">{t('stm.card.diff')}: {fmt(c.line - billOf(c), i18n.locale, { sign: true })}</small>{/if}
								<button class="tobal" disabled={busy} onclick={() => toBalance(c.accountId!)}>{t('stm.card.toBalance')}</button>
							{/if}
						{/if}
					</span>
				</div>
				{#if c.accountId === null && c.card && cardForm[c.card] && !data.closed}
					{@const f = cardForm[c.card]}
					<form class="ask" onsubmit={(e) => (e.preventDefault(), saveCard(c.card!))}>
						<b>{t('stm.card.whose')} ••{c.card}?</b>
						<select bind:value={f.accountId} aria-label={t('stm.card.which')}>
							<option value={null} disabled>{t('stm.card.which')}…</option>
							{#each free as a (a.id)}<option value={a.id}>{a.name} · {person(a.personId)?.name}</option>{/each}
							<option value="">{t('stm.card.new')}</option>
						</select>
						{#if f.accountId === ''}
							<input placeholder={t('stm.card.name')} bind:value={f.name} aria-label={t('stm.card.name')} />
							<div class="people">
								{#each data.people as p (p.id)}<button type="button" class:on={f.personId === p.id} aria-pressed={f.personId === p.id} style:--c={tint(p.id)} onclick={() => (f.personId = p.id)}><span class="dot"></span>{p.name}</button>{/each}
							</div>
							<label class="chk"><input type="checkbox" bind:checked={f.joint} /> {t('stm.card.joint')}</label>
						{/if}
						<button class="primary" disabled={busy || f.accountId === null || (f.accountId === '' && !f.name.trim())}>{t('save')}</button>
					</form>
				{/if}
			{/each}
		</section>
	{/if}

	{#if rows.length}
		<div class="summary" bind:clientHeight={summaryH}>
			<div class="counts">
				{#if data.counts.card}<span class="wait">{t('stm.waitCards')}: {data.counts.card}</span>{:else if waiting}<span class="wait">{t('stm.waiting')}: {waiting}</span>{:else}<span class="ok"><Check size={14} /> {t('stm.allClear')}</span>{/if}
				{#if data.counts.written}<span>{t('stm.part.written')}: {data.counts.written}</span>{/if}
			</div>
			<div class="go">
				{#if !data.closed}
					<button class="primary" disabled={busy || !data.ready.n} onclick={write}>{t('stm.write')} {data.ready.n ? `${data.ready.n} · ${fmt(data.ready.sum, i18n.locale)} ₪` : ''}</button>
					<button class="icon" aria-label={t('stm.undo')} title={t('stm.undo')} onclick={() => (undoing = true)}><Undo2 size={18} /></button>
				{/if}
			</div>
		</div>
	{/if}

	{#if allRows.length}
		<div class="find" role="search">
			<label class="q"><Search size={16} /><input type="search" dir="auto" placeholder={t('stm.find')} aria-label={t('stm.find')} bind:value={q} /></label>
			<button class="icon fbtn" class:on={filtersOpen || nFilters > 0} aria-expanded={filtersOpen} aria-label={t('stm.filters')} title={t('stm.filters')} onclick={() => (filtersOpen = !filtersOpen)}><SlidersHorizontal size={18} />{#if nFilters}<span class="badge">{nFilters}</span>{/if}</button>
			{#if finding}<button class="icon" aria-label={t('stm.find.clear')} title={t('stm.find.clear')} onclick={clearFind}><X size={18} /></button>{/if}
			<HelpIcon topic="statements.find" />
			{#if filtersOpen}
				<div class="filters">
					<select bind:value={fCard} aria-label={t('stm.f.card')}>
						<option value={null}>{t('stm.f.card')}: {t('stm.f.all')}</option>
						{#each usedCards as c (c)}<option value={c}>••{c}{data.cards.find((x) => x.card === c)?.name ? ` · ${data.cards.find((x) => x.card === c)?.name}` : ''}</option>{/each}
					</select>
					<select bind:value={fPerson} aria-label={t('stm.f.person')}>
						<option value={null}>{t('stm.f.person')}: {t('stm.f.all')}</option>
						{#each data.people as p (p.id)}<option value={p.id}>{p.name}</option>{/each}
					</select>
					<select bind:value={fCat} aria-label={t('frame.cat')}>
						<option value={null}>{t('frame.cat')}: {t('stm.f.all')}</option>
						{#each usedCats as c (c.id)}<option value={c.id}>{c.name}</option>{/each}
					</select>
				</div>
			{/if}
			{#if finding}<p class="found">{t('stm.found')}: {rows.length} · <Money value={rows.reduce((n, r) => n + (r.amount ?? 0), 0)} /></p>{/if}
		</div>
	{/if}

	{#if decide.length}
		<section class="card part decide" style:--bulk-top="{summaryH + 8}px" use:foldable={'stm:decide'} aria-label={t('stm.part.decide')}>
			<h2>{t('stm.part.decide')} <small>{decide.length}</small> <HelpIcon topic="statements.decide" /></h2>
			{#if !data.closed && decide.length > 1}
				{#if pickedGroups.length}
					<BulkBar n={pickedGroups.length} categories={data.categories} quick={data.recent} label={t('stm.bulk.to')} disabled={busy} onPick={(id) => decidePicked({ categoryId: id })} onClear={() => (chosen = [])}>
						<button class="icon" aria-label={t('stm.skip')} title={t('stm.skip')} disabled={busy} onclick={() => decidePicked({ skip: true })}><SkipForward size={18} /></button>
					</BulkBar>
				{/if}
				<label class="all"><input type="checkbox" checked={allPicked} onchange={() => (chosen = allPicked ? [] : decide.map((g) => g.key))} /> {t('rules.pickAll')} · {decide.length}</label>
			{/if}
			<ul>
				{#each decide as g (g.key)}
					<li class="line choose">
						{#if !data.closed && decide.length > 1}<input type="checkbox" checked={chosen.includes(g.key)} onchange={() => togglePick(g.key)} aria-label={g.rows[0].merchant} />{/if}
						<button class="open" disabled={data.closed} onclick={() => (deciding = { rows: g.rows, single: false })}>
							<span class="d num">{g.rows.length > 1 ? `×${g.rows.length}` : day(g.rows[0].date, i18n.locale)}</span>
							<span class="m">
								<span class="name">{g.rows[0].merchant}{#if g.rows[0].ask}<span class="tag">{t('stm.asked')}</span>{/if}</span>
								<small>{[g.rows[0].note, g.rows[0].hint !== null ? `${t('stm.hint')}: ${catName(g.rows[0].hint)}` : g.rows[0].branch ? `${t('stm.issuer')}: ${g.rows[0].branch}` : '', g.rows[0].ruleNote ? `«${g.rows[0].ruleNote}»` : ''].filter(Boolean).join(' · ')}</small>
							</span>
							<span class="a"><Money value={g.sum} /><span class="who" style:--c={tint(g.rows[0].personId)}>{g.rows[0].card ? `••${g.rows[0].card}` : ''}</span></span>
						</button>
					</li>
				{/each}
			</ul>
		</section>
	{/if}

	{#if conflicts.length}
		<section class="card part conflict" use:foldable={'stm:conflict'} aria-label={t('stm.part.conflict')}>
			<h2>{t('stm.part.conflict')} <small>{conflicts.length}</small> <HelpIcon topic="statements.conflict" /></h2>
			<ul>
				{#each conflicts as r (r.id)}
					{#snippet why()}
						<div class="why">
							<p>
								{#if r.conflict?.kind === 'dup'}{t('stm.c.dup')}: {day(r.conflict.expense.date, i18n.locale)} · {fmt(r.conflict.expense.amount, i18n.locale)} · {r.conflict.expense.note ?? catName(r.conflict.expense.categoryId)}
								{:else if r.conflict?.kind === 'rules'}{t('stm.c.rules')}: {r.conflict.categories.map(catName).join(' / ')}
								{:else if r.conflict?.kind === 'twice'}{t('stm.c.twice')}
								{:else if r.conflict?.kind === 'part'}{t('stm.c.part')} {r.conflict.expected}/{r.part?.of}
								{:else if r.conflict?.kind === 'rate'}{t('stm.c.rate')} {day(r.charged ?? r.date, i18n.locale)}{/if}
							</p>
							{#if r.conflict?.kind === 'rate'}
								<form class="rate" onsubmit={(e) => (e.preventDefault(), act({ action: 'row', id: r.id, rate: Number(new FormData(e.currentTarget).get('rate')) }))}>
									<input name="rate" inputmode="decimal" placeholder="3.70" aria-label={t('stm.rate')} />
									<span>₪ / 1 {r.orig?.currency}</span>
									<button>{t('save')}</button>
								</form>
							{:else}
								<div class="acts">
									<button onclick={() => act({ action: 'row', id: r.id, decision: 'take' })}>{t('stm.take')}</button>
									<button onclick={() => act({ action: 'row', id: r.id, decision: 'skip' })}>{t('stm.skip')}</button>
									{#if r.conflict?.kind === 'rules'}<button onclick={() => (deciding = { rows: [r], single: true })}>{t('stm.choose')}</button>{/if}
								</div>
							{/if}
						</div>
					{/snippet}
					{@render line(r, why)}
				{/each}
			</ul>
		</section>
	{/if}

	{#if others.length}
		<section class="card part" use:foldable={'stm:other'} aria-label={t('stm.part.other')}>
			<h2>{t('stm.part.other')} <small>{others.length}</small> <HelpIcon topic="statements.other" /></h2>
			<ul>
				{#each others as r (r.id)}
					{#snippet where()}
						<div class="why">
							<p>{t('stm.chargedOn')} {day(r.charged ?? r.date, i18n.locale)} → {monthName(r.suggested)}</p>
							<div class="acts">
								<button onclick={() => act({ action: 'row', id: r.id, month, decision: null })}>{t('stm.into')} {monthName(month)}</button>
								<button onclick={() => act({ action: 'row', id: r.id, decision: 'take' })}>{t('stm.into')} {monthName(r.month)}</button>
								<button onclick={() => act({ action: 'row', id: r.id, decision: 'skip' })}>{t('stm.skip')}</button>
							</div>
						</div>
					{/snippet}
					{@render line(r, where)}
				{/each}
			</ul>
		</section>
	{/if}

	{#if repeats.length}
		<section class="card part" use:foldable={'stm:repeat'} aria-label={t('stm.part.repeat')}>
			<h2>{t('stm.part.repeat')} <small>{repeats.length}</small> <HelpIcon topic="statements.month" /></h2>
			<ul>
				{#each repeats as r (r.id)}
					{#snippet change()}
						<p class="cat">{catName(r.categoryId)}{#if r.repeat?.changed}<span class="warn"> · {t('stm.changed')}: {fmt(r.repeat.prev, i18n.locale)} → {fmt(r.amount, i18n.locale)}</span>{/if}</p>
					{/snippet}
					{@render line(r, change)}
				{/each}
			</ul>
		</section>
	{/if}

	{#if byCategory.length}
		<section class="card part" use:foldable={'stm:month'} aria-label={t('stm.part.month')}>
			<h2>{t('stm.part.month')} <small>{of('month').length}</small> <HelpIcon topic="statements.month" /></h2>
			{#each byCategory as g (g.key)}
				<details class="group" open={finding}>
					<summary><span>{catName(g.key)} <small>{g.rows.length}</small></span><Money value={g.sum} /></summary>
					<ul>{#each g.rows as r (r.id)}{@render line(r)}{/each}</ul>
				</details>
			{/each}
		</section>
	{/if}

	{#if futures.length}
		<section class="card part" use:foldable={'stm:futures'} aria-label={t('stm.part.futures')}>
			<h2>{t('stm.part.futures')} <small>{futures.length}</small> <HelpIcon topic="statements.futures" /></h2>
			<ul>
				{#each futures as r (r.id)}
					<li class="future">
						<label class="chk"><input type="checkbox" checked={r.futuresOn} disabled={data.closed} onchange={(e) => act({ action: 'row', id: r.id, futures: e.currentTarget.checked })} />
							<span><b>{r.merchant}</b> <span class="tag">{r.part?.n}/{r.part?.of}</span> · {catName(r.categoryId)}</span></label>
						<p class="months"><CalendarClock size={14} /> {r.futures.map((f) => `${monthName(f.month)} ${fmt(f.amount, i18n.locale)}`).join(' · ')}</p>
					</li>
				{/each}
			</ul>
		</section>
	{/if}

	{#if data.expected.length}
		<section class="card part" use:foldable={'stm:expected'} aria-label={t('stm.part.expected')}>
			<h2>{t('stm.part.expected')} <small>{data.expected.length}</small> <HelpIcon topic="statements.futures" /></h2>
			<ul>
				{#each data.expected as x (x.id)}
					<li class="future">
						<span class="exp"><span><b>{x.merchant}</b> <span class="tag">{x.n}/{x.of}</span> · {catName(x.categoryId)}{#if x.card}<span class="who" style:--c={tint(x.personId)}> ••{x.card}</span>{/if}</span>
							<span class="a"><Money value={x.amount} />{#if x.status === 'paid'}<small class="ok"><Check size={13} /> {t('stm.expected.paid')}</small>{/if}</span></span>
					</li>
				{/each}
			</ul>
		</section>
	{/if}

	{#if quiet.length}
		<section class="card part quiet" use:foldable={'stm:quiet'} aria-label={t('stm.part.quiet')}>
			<h2>{t('stm.part.quiet')} <small>{quiet.length}</small></h2>
			{#each ['written', 'known', 'skipped', 'zero'] as const as k (k)}
				{@const list = of(k)}
				{#if list.length}
					<details class="group" open={finding}>
						<summary><span>{t(`stm.part.${k}`)} <small>{list.length}</small></span><Money value={list.reduce((n, r) => n + (r.amount ?? 0), 0)} /></summary>
						<ul>
							{#each list as r (r.id)}
								{#snippet back()}{#if k === 'skipped' && !data?.closed}<div class="acts"><button onclick={() => act({ action: 'row', id: r.id, decision: null })}>{t('stm.unskip')}</button></div>{/if}{/snippet}
								{@render line(r, back)}
							{/each}
						</ul>
					</details>
				{/if}
			{/each}
		</section>
	{/if}

	{#if !rows.length && !data.files.length && !loading.length}<p class="note">{t('stm.empty')}</p>{/if}
{/if}

{#if deciding && data}
	<DecideSheet rows={deciding.rows} single={deciding.single} categories={data.categories} recent={data.recent} onSave={saveDecision(deciding.rows, deciding.single)} onSkip={deciding.rows[0].where === 'written' ? undefined : skipRows(deciding.rows)} onSplit={!deciding.single && deciding.rows.length > 1 ? splitRows(deciding.rows) : undefined} onClose={() => (deciding = null)} />
{/if}
{#if wizard}
	<Wizard file={wizard.file} sheet={wizard.sheet} sample={wizard.sample} onSave={saveFormat} onClose={() => (wizard = null)} />
{/if}
{#if undoing}
	<Sheet title={t('stm.undo')} sub={monthName(month)} onClose={() => (undoing = false)}>
		<p>{t('stm.undo.ask')}</p>
		<label class="chk"><input type="checkbox" bind:checked={keepRules} /> {t('stm.undo.keep')}</label>
		{#snippet actions()}<button class="primary danger" disabled={busy} onclick={undo}>{t('stm.undo')}</button>{/snippet}
	</Sheet>
{/if}

<style>
	.head {
		display: flex;
		align-items: center;
		gap: 8px;
		flex-wrap: wrap;
	}
	h1 {
		display: flex;
		align-items: center;
		gap: 8px;
		margin: 0;
		font-size: 26px;
		flex: 1;
	}
	.back,
	.icon {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 40px;
		height: 40px;
		border: none;
		border-radius: 10px;
		background: var(--surface);
		color: inherit;
		cursor: pointer;
	}
	.rules {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-height: 40px;
		padding: 0 12px;
		border-radius: 10px;
		background: var(--surface);
		color: inherit;
		text-decoration: none;
		font-size: 14px;
	}
	.nav {
		margin: 10px 0 12px;
	}
	.card {
		max-width: 720px;
		box-sizing: border-box;
		margin-bottom: 12px;
		padding: 12px 14px;
		border-radius: var(--r);
		background: var(--surface);
	}
	.card h2 {
		display: flex;
		align-items: center;
		gap: 6px;
		margin: 0 0 8px;
		font-size: 17px;
	}
	.card h2 small {
		font-weight: 400;
		color: var(--muted);
	}
	.files.drag {
		outline: 2px dashed var(--accent);
	}
	.pick {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		min-height: 46px;
		padding: 0 16px;
		border-radius: 12px;
		background: var(--accent);
		color: var(--accent-text);
		font-weight: 700;
		cursor: pointer;
	}
	.pick input {
		display: none;
	}
	.hint,
	.loading {
		margin: 6px 0 0;
		font-size: 13px;
		color: var(--muted);
	}
	.files-list {
		margin: 8px 0 0;
		padding: 0;
		list-style: none;
	}
	.file {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0 8px;
		padding: 4px 0;
		border-top: 1px solid var(--line);
	}
	.fname {
		display: grid;
		min-width: 0;
		flex: 1;
	}
	.fname b {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-size: 14px;
	}
	.fname small {
		color: var(--muted);
		font-size: 12px;
	}
	.unread {
		flex-basis: 100%;
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 6px;
		margin: 6px 0 0;
		color: var(--warn, #b97a00);
		font-size: 14px;
	}
	.unread button,
	.acts button,
	.rate button {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		min-height: 36px;
		padding: 0 12px;
		border: 1px solid var(--line);
		border-radius: 999px;
		background: var(--bg);
		color: inherit;
		font-size: 14px;
		cursor: pointer;
	}
	.cardrow {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr) auto;
		align-items: center;
		gap: 4px 10px;
		padding: 8px 0;
		border-bottom: 1px solid var(--line);
	}
	.cnum {
		font-weight: 700;
		color: var(--c);
	}
	.cname,
	.csum {
		display: grid;
	}
	.csum {
		text-align: end;
	}
	.cname small,
	.csum small {
		color: var(--muted);
		font-size: 12px;
	}
	.check {
		grid-column: 2 / -1;
		display: flex;
		flex-wrap: wrap;
		justify-content: flex-end;
		gap: 8px;
	}
	.ok {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		color: var(--up);
	}
	.warn {
		color: var(--down);
	}
	.ask {
		display: grid;
		gap: 8px;
		margin: 8px 0;
		padding: 10px;
		border-radius: 10px;
		background: var(--surface-2);
	}
	.ask select,
	.ask input:not([type='checkbox']),
	.rate input {
		min-height: 42px;
		padding: 0 10px;
		border: 1px solid var(--line);
		border-radius: 10px;
		background: var(--bg);
		color: inherit;
		font-size: 16px;
	}
	.people {
		display: flex;
		gap: 6px;
	}
	.people button {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-height: 38px;
		padding: 0 12px;
		border: 1px solid var(--line);
		border-radius: 999px;
		background: var(--bg);
		color: inherit;
		cursor: pointer;
	}
	.people button.on {
		border-color: var(--c);
		font-weight: 700;
	}
	.dot {
		width: 10px;
		height: 10px;
		border-radius: 50%;
		background: var(--c);
	}
	.primary {
		min-height: 46px;
		padding: 0 16px;
		border: none;
		border-radius: 12px;
		background: var(--accent);
		color: var(--accent-text);
		font-weight: 700;
		font-size: 15px;
		cursor: pointer;
	}
	.primary:disabled {
		opacity: 0.5;
	}
	.danger {
		background: var(--down) !important;
		color: #fff !important;
	}
	.chk {
		display: flex;
		align-items: center;
		gap: 8px;
	}
	.summary {
		position: sticky;
		top: 0;
		z-index: 5;
		max-width: 720px;
		box-sizing: border-box;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		margin-bottom: 12px;
		padding: 8px 10px;
		border-radius: var(--r);
		background: var(--surface);
		box-shadow: 0 0 0 1px var(--line);
	}
	.counts {
		display: flex;
		flex-wrap: wrap;
		gap: 10px;
		font-size: 14px;
	}
	.counts .wait {
		color: var(--down);
		font-weight: 700;
	}
	.go {
		display: flex;
		gap: 6px;
	}
	.part ul {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.decide {
		border-inline-start: 4px solid var(--accent);
	}
	.all {
		display: flex;
		align-items: center;
		gap: 8px;
		min-height: 40px;
		font-size: 14px;
		color: var(--muted);
	}
	.choose {
		display: flex;
		align-items: center;
		gap: 10px;
	}
	.choose .open {
		flex: 1;
		width: auto;
		min-width: 0;
	}
	.choose input {
		flex: none;
		width: 20px;
		height: 20px;
	}
	.conflict {
		border-inline-start: 4px solid var(--down);
	}
	.line {
		border-bottom: 1px solid var(--line);
	}
	.open {
		display: grid;
		grid-template-columns: 3.2em minmax(0, 1fr) auto;
		align-items: center;
		gap: 8px;
		width: 100%;
		min-height: 48px;
		padding: 6px 0;
		border: none;
		background: none;
		color: inherit;
		text-align: start;
		font-size: 15px;
		cursor: pointer;
	}
	.open:disabled {
		cursor: default;
	}
	.d {
		font-size: 13px;
		color: var(--muted);
	}
	.m {
		display: grid;
		min-width: 0;
	}
	.name {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		overflow-wrap: anywhere;
	}
	.m small {
		color: var(--muted);
		font-size: 12px;
		overflow-wrap: anywhere;
	}
	.a {
		display: grid;
		justify-items: end;
	}
	.who {
		font-size: 11px;
		color: var(--c);
	}
	/* a card's number reads left to right in Hebrew too */
	.who,
	.cnum {
		direction: ltr;
		unicode-bidi: isolate;
	}
	.tag {
		padding: 0 6px;
		border-radius: 6px;
		background: var(--surface-2);
		font-size: 12px;
		color: var(--muted);
	}
	.why {
		padding: 0 0 8px;
		padding-inline-start: 3.7em;
	}
	.why p,
	.cat {
		margin: 0 0 6px;
		font-size: 13px;
		color: var(--muted);
	}
	.cat {
		padding-inline-start: 3.7em;
	}
	.acts,
	.rate {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px;
	}
	.rate input {
		width: 6em;
	}
	.group summary {
		display: flex;
		justify-content: space-between;
		align-items: center;
		min-height: 40px;
		cursor: pointer;
		font-weight: 600;
	}
	.group summary small {
		font-weight: 400;
		color: var(--muted);
	}
	.future {
		padding: 6px 0;
		border-bottom: 1px solid var(--line);
	}
	.months {
		display: flex;
		align-items: center;
		gap: 6px;
		margin: 4px 0 0;
		font-size: 13px;
		color: var(--muted);
	}
	.exp {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 8px;
	}
	.quiet h2 {
		color: var(--muted);
	}
	.error {
		color: var(--down);
	}
	.find {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px;
		margin: 0 0 12px;
	}
	.find .q {
		display: flex;
		align-items: center;
		gap: 6px;
		flex: 1;
		min-width: 0;
		min-height: 40px;
		padding: 0 10px;
		border: 1px solid var(--line);
		border-radius: 10px;
		background: var(--surface);
		color: var(--muted);
	}
	.find .q input {
		flex: 1;
		min-width: 0;
		border: none;
		background: none;
		outline: none;
		color: var(--text);
	}
	.fbtn {
		position: relative;
	}
	.fbtn.on {
		background: var(--surface);
		color: var(--text);
	}
	.badge {
		position: absolute;
		top: 2px;
		inset-inline-end: 2px;
		min-width: 16px;
		height: 16px;
		border-radius: 8px;
		background: var(--text);
		color: var(--bg);
		font-size: 11px;
		line-height: 16px;
		text-align: center;
	}
	.filters {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
		gap: 6px;
		flex-basis: 100%;
	}
	.filters select {
		min-height: 40px;
		padding: 0 8px;
		border: 1px solid var(--line);
		border-radius: 10px;
		background: var(--surface);
	}
	.found {
		flex-basis: 100%;
		margin: 0;
		font-size: 13px;
		color: var(--muted);
	}
	.catof {
		display: block;
		font-size: 12px;
		font-weight: 600;
		color: var(--text);
		opacity: 0.75;
	}
	.toast {
		position: fixed;
		inset-inline: 16px;
		bottom: calc(var(--tabbar-h) + env(safe-area-inset-bottom) + 16px);
		z-index: 40;
		max-width: 480px;
		margin: 0 auto;
		padding: 12px 16px;
		border-radius: 12px;
		background: var(--text);
		color: var(--bg);
		text-align: center;
	}
	.note {
		color: var(--muted);
	}
	.tobal {
		min-height: 28px;
		padding: 0 10px;
		border: 1px solid var(--line);
		border-radius: 999px;
		background: var(--surface);
		font-size: 12px;
		font-weight: 600;
		cursor: pointer;
	}
</style>
