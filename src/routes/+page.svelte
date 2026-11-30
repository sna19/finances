<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { replaceState } from '$app/navigation';
	import ChevronLeft from '@lucide/svelte/icons/chevron-left';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import Plus from '@lucide/svelte/icons/plus';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import LineRow from '#lib/LineRow.svelte';
	import { CARRIES, familyBalance, personBalance, type Line, type PersonBalance, type Section } from '#lib/balance.js';
	import { addMonths, fmt, isMonth, thisMonth } from '#lib/money.js';
	import { colorOf, paletteKeys } from '#lib/palette.js';
	import { i18n, monthName, t, type Key } from '#lib/i18n.svelte.js';

	/**
	 * The month's preliminary balance — the spreadsheet's «מאזן»: every card's bill, the standing orders and the
	 * incomes of each of the two, with a running total; one person, the other, or both side by side with the
	 * family's total, where money passed between them is not counted twice.
	 */
	interface Person {
		id: number;
		name: string;
		color: string;
	}
	interface Data {
		month: string;
		people: Person[];
		accounts: { id: number; personId: number; kind: string; name: string }[];
		lines: Line[];
		months: string[];
		source: string | null;
	}
	let month = $state(thisMonth());
	let data = $state<Data | null>(null);
	let problem = $state<string | null>(null);
	let view = $state<number | 'all'>('all');
	let more = $state<Line | null>(null);
	let note = $state('');

	const balances = $derived(data ? data.people.map((p) => personBalance(p.id, data!.lines)) : []);
	const family = $derived(familyBalance(balances));
	const shown = $derived(view === 'all' ? balances : balances.filter((b) => b.personId === view));
	const person = (id: number | null) => data?.people.find((p) => p.id === id);
	const firstRun = $derived(!!data && !data.accounts.length && !data.months.length);
	const dark = $state({ on: false });

	async function api(url: string, body?: unknown) {
		const r = await fetch(url, body === undefined ? undefined : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
		if (!r) throw new Error(t('error.net'));
		const j = await r.json().catch(() => ({}));
		if (!r.ok) throw new Error(j.message ?? t('error.net'));
		return j;
	}
	async function load(m = month) {
		try {
			data = await api(`/api/month?m=${m}`);
			month = m;
			problem = null;
			replaceState(`/?m=${m}`, {});
		} catch (e) {
			problem = (e as Error).message;
		}
	}
	onMount(() => {
		const m = page.url.searchParams.get('m');
		try {
			const v = JSON.parse(localStorage.getItem('finances-view') ?? '"all"');
			if (v === 'all' || Number.isInteger(v)) view = v;
		} catch {
			/* ignore */
		}
		const mq = window.matchMedia('(prefers-color-scheme: dark)');
		dark.on = mq.matches;
		mq.addEventListener('change', (e) => (dark.on = e.matches));
		load(isMonth(m) ? m : thisMonth());
	});
	function setView(v: number | 'all') {
		view = v;
		try {
			localStorage.setItem('finances-view', JSON.stringify(v));
		} catch {
			/* ignore */
		}
	}
	async function start() {
		try {
			data = await api('/api/month', { month });
		} catch (e) {
			problem = (e as Error).message;
		}
	}
	function put(line: Line) {
		if (!data) return;
		data.lines = data.lines.some((l) => l.id === line.id) ? data.lines.map((l) => (l.id === line.id ? line : l)) : [...data.lines, line];
	}
	async function edit(id: number, patch: Record<string, unknown>): Promise<string | null> {
		try {
			put((await api('/api/lines', { action: 'edit', id, ...patch })).line);
			return null;
		} catch (e) {
			return (e as Error).message;
		}
	}
	async function add(personId: number, section: Section) {
		try {
			const { line } = await api('/api/lines', { action: 'add', month, personId, section });
			put(line);
			// the new row is ready to be typed into
			setTimeout(() => document.querySelector<HTMLInputElement>(`[data-line="${line.id}"] input.label`)?.focus());
		} catch (e) {
			problem = (e as Error).message;
		}
	}
	async function remove(l: Line) {
		try {
			await api('/api/lines', { action: 'delete', id: l.id });
			if (data) data.lines = data.lines.filter((x) => x.id !== l.id);
			more = null;
		} catch (e) {
			problem = (e as Error).message;
		}
	}
	function openMore(l: Line) {
		more = l;
		note = l.note ?? '';
	}
	async function patchMore(patch: Record<string, unknown>) {
		if (!more) return;
		const err = await edit(more.id, patch);
		if (err) problem = err;
		else more = data?.lines.find((l) => l.id === more!.id) ?? null;
	}
	const sign = (v: number) => (v > 0 ? 'up' : v < 0 ? 'down' : '');
	const tint = (p: Person | undefined) => (p ? colorOf(p.color)[dark.on ? 'dark' : 'light'] : 'var(--muted)');

	// ── the first start: who, and their cards and accounts ─────────────────────
	let setup = $state([
		{ name: '', color: 'blue', cards: '', banks: '' },
		{ name: '', color: 'pink', cards: '', banks: '' }
	]);
	let busy = $state(false);
	async function begin() {
		if (!data) return;
		busy = true;
		try {
			for (const [i, s] of setup.entries()) {
				const p = data.people[i];
				await api('/api/setup', { action: 'person', id: p.id, name: s.name.trim(), color: s.color });
				for (const [kind, text] of [['card', s.cards], ['bank', s.banks]] as const)
					for (const name of text.split('\n').map((x) => x.trim()).filter(Boolean)) await api('/api/setup', { action: 'account', personId: p.id, kind, name });
			}
			await start();
		} catch (e) {
			problem = (e as Error).message;
		}
		busy = false;
	}
</script>

{#snippet summary(b: { start: number; income: number; spent: number; balance: number })}
	<dl class="sum">
		{#if b.start}<div><dt>{t('sum.start')}</dt><dd class="num">{fmt(b.start, i18n.locale)}</dd></div>{/if}
		<div><dt>{t('sum.income')}</dt><dd class="num">{fmt(b.income, i18n.locale)}</dd></div>
		<div><dt>{t('sum.spent')}</dt><dd class="num">{fmt(-b.spent, i18n.locale)}</dd></div>
		<div class="total"><dt>{t('sum.balance')}</dt><dd class="num {sign(b.balance)}">{fmt(b.balance, i18n.locale, { sign: true })}</dd></div>
	</dl>
{/snippet}

{#snippet block(b: PersonBalance)}
	{@const p = person(b.personId)}
	<section class="person" style:--c={tint(p)} aria-label={p?.name}>
		<header>
			<h2><span class="dot"></span>{p?.name}</h2>
			<b class="num {sign(b.balance)}">{fmt(b.balance, i18n.locale, { sign: true })}</b>
		</header>
		{#each b.sections as s (s.section)}
			<div class="sec">
				<h3>
					<span>{t(`sec.${s.section}` as Key)}</span>
					{#if s.rows.length}<span class="num">{fmt(s.total, i18n.locale)}</span>{/if}
					<button aria-label="{t('line.add')}: {t(`sec.${s.section}` as Key)}" onclick={() => add(b.personId, s.section)}><Plus size={16} /></button>
				</h3>
				{#if s.rows.length}
					<ul>
						{#each s.rows as r (r.line.id + (r.mirror ? 'm' : ''))}
							<div data-line={r.line.id} style="display: contents">
								<LineRow row={r} other={person(r.mirror ? r.line.personId : r.line.transferTo)?.name} onEdit={(patch) => edit(r.line.id, patch)} onMore={() => openMore(r.line)} />
							</div>
						{/each}
					</ul>
				{/if}
			</div>
		{/each}
		{@render summary(b)}
	</section>
{/snippet}

<div class="head">
	<div>
		<h1>{t('balance.title')}</h1>
		<p class="remind">{t('balance.remind')}</p>
	</div>
	<div class="monthnav">
		<button aria-label={t('month.prev')} onclick={() => load(addMonths(month, -1))}><ChevronLeft size={20} class="flip" /></button>
		<button class="mname" title={t('month.today')} onclick={() => load(thisMonth())}>{monthName(month)}</button>
		<button aria-label={t('month.next')} onclick={() => load(addMonths(month, 1))}><ChevronRight size={20} class="flip" /></button>
	</div>
</div>

{#if problem}<p class="error" role="alert">{problem}</p>{/if}

{#if data && firstRun}
	<section class="card setup">
		<h2>{t('setup.title')}</h2>
		<p class="muted">{t('setup.lead')}</p>
		<div class="two">
			{#each setup as s, i (i)}
				<div class="who" style:--c={colorOf(s.color)[dark.on ? 'dark' : 'light']}>
					<label>{t('setup.name')} <input bind:value={s.name} maxlength="40" /></label>
					<div class="colors" role="radiogroup" aria-label={t('setup.name')}>
						{#each paletteKeys as k (k)}
							<button role="radio" aria-checked={s.color === k} class:on={s.color === k} style:--sw={colorOf(k)[dark.on ? 'dark' : 'light']} aria-label={colorOf(k).name[i18n.lang === 'he' ? 1 : 0]} onclick={() => (s.color = k)}></button>
						{/each}
					</div>
					<label>{t('setup.cards')} <small>{t('setup.perLine')}</small><textarea rows="5" bind:value={s.cards}></textarea></label>
					<label>{t('setup.banks')} <small>{t('setup.perLine')}</small><textarea rows="2" bind:value={s.banks}></textarea></label>
				</div>
			{/each}
		</div>
		<button class="primary" disabled={busy || setup.some((s) => !s.name.trim())} onclick={begin}>{t('setup.go')}</button>
	</section>
{:else if data}
	<div class="views" role="radiogroup" aria-label={t('balance.title')}>
		{#each data.people as p (p.id)}
			<button role="radio" aria-checked={view === p.id} class:on={view === p.id} style:--c={tint(p)} onclick={() => setView(p.id)}><span class="dot"></span>{p.name}</button>
		{/each}
		<button role="radio" aria-checked={view === 'all'} class:on={view === 'all'} onclick={() => setView('all')}>{t('view.all')}</button>
	</div>

	{#if !data.lines.length}
		<section class="card empty">
			<h2>{t('month.empty')}</h2>
			<p class="muted">{data.source ? `${t('month.from')} ${monthName(data.source)}.` : t('month.fromAccounts')}</p>
			<button class="primary" onclick={start}>{t('month.start')}</button>
		</section>
	{:else}
		{#if view === 'all'}
			<section class="card family">
				<h2>{t('sum.family')}</h2>
				{@render summary(family)}
				{#if family.inside}<p class="muted small">{t('sum.inside')}: <span class="num">{fmt(family.inside, i18n.locale)}</span></p>{/if}
			</section>
		{/if}
		<div class="blocks" class:two={shown.length > 1}>
			{#each shown as b (b.personId)}{@render block(b)}{/each}
		</div>
	{/if}
{/if}

{#if more}
	{@const l = more}
	{@const others = (data?.people ?? []).filter((p) => p.id !== l.personId)}
	<div class="backdrop" role="presentation" onclick={() => (more = null)}></div>
	<div class="sheet" role="dialog" aria-label={l.label || t('line.more')}>
		<header><b>{l.label || t('line.more')}</b><button class="link" onclick={() => (more = null)}>{t('done')}</button></header>
		{#if l.expr && l.expr !== String((l.amount ?? 0) / 100)}<p class="muted small">{t('line.breakdown')}: <span class="num">{l.expr}</span></p>{/if}
		{#if l.section !== 'income' && l.section !== 'start'}
			<p class="lbl">{t('line.transfer')}</p>
			<div class="seg wrap">
				<button class:on={l.transferTo === null} onclick={() => patchMore({ transferTo: null })}>{t('line.transfer.none')}</button>
				{#each others as p (p.id)}<button class:on={l.transferTo === p.id} onclick={() => patchMore({ transferTo: p.id })}>{p.name}</button>{/each}
			</div>
			<p class="muted small">{t('line.transfer.hint')}</p>
		{/if}
		<p class="lbl">{t('line.carry')}</p>
		<div class="seg">
			{#each CARRIES as c (c)}<button class:on={l.carry === c} onclick={() => patchMore({ carry: c })}>{t(`carry.${c}` as Key)}</button>{/each}
		</div>
		<label class="lbl" for="lnote">{t('line.note')}</label>
		<textarea id="lnote" rows="2" bind:value={note} onchange={() => patchMore({ note })}></textarea>
		<button class="danger" onclick={() => remove(l)}><Trash2 size={16} /> {t('line.delete')}</button>
	</div>
{/if}

<style>
	.head {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-end;
		justify-content: space-between;
		gap: 8px 16px;
		margin: 8px 0 12px;
	}
	h1 {
		margin: 0;
		font-size: 26px;
	}
	.remind {
		margin: 2px 0 0;
		font-size: 13px;
		font-style: italic;
		color: var(--muted);
	}
	.monthnav {
		display: flex;
		align-items: center;
		gap: 2px;
		padding: 2px;
		border-radius: var(--r);
		background: var(--surface);
	}
	.monthnav button {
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
		min-width: 9.5em !important;
		font-weight: 700;
	}
	:global([dir='rtl'] .flip) {
		transform: scaleX(-1);
	}
	.views {
		display: flex;
		gap: 2px;
		padding: 2px;
		margin-bottom: 12px;
		border-radius: var(--r);
		background: var(--surface-2);
	}
	.views button {
		flex: 1;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 8px;
		min-height: 40px;
		border: none;
		border-radius: 10px;
		background: none;
		color: var(--muted);
		cursor: pointer;
	}
	.views button.on {
		background: var(--surface);
		color: var(--text);
		font-weight: 700;
		box-shadow: 0 1px 3px rgb(0 0 0 / 0.12);
	}
	.dot {
		flex: none;
		width: 10px;
		height: 10px;
		border-radius: 50%;
		background: var(--c);
	}
	.card,
	.person {
		padding: 12px 14px;
		border-radius: var(--r);
		background: var(--surface);
	}
	.card {
		margin-bottom: 12px;
	}
	.card h2,
	.person h2 {
		margin: 0;
		font-size: 18px;
	}
	.blocks {
		display: grid;
		gap: 12px;
	}
	@media (min-width: 900px) {
		.blocks.two {
			grid-template-columns: 1fr 1fr;
			align-items: start;
		}
	}
	/* each person's records carry their colour: a bar on the side, the dot by the name */
	.person {
		border-inline-start: 4px solid var(--c);
	}
	.person > header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		margin-bottom: 4px;
	}
	.person h2 {
		display: flex;
		align-items: center;
		gap: 8px;
	}
	.person > header b {
		font-size: 18px;
	}
	.sec h3 {
		display: flex;
		align-items: center;
		gap: 8px;
		margin: 10px 0 2px;
		padding-inline-start: 8px;
		font-size: 12px;
		font-weight: 700;
		letter-spacing: 0.04em;
		text-transform: uppercase;
		color: var(--c);
	}
	.sec h3 span:first-child {
		flex: 1;
	}
	.sec h3 .num {
		color: var(--muted);
		font-weight: 600;
	}
	.sec h3 button {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 28px;
		height: 28px;
		border: none;
		border-radius: 8px;
		background: var(--surface-2);
		color: var(--text);
		cursor: pointer;
	}
	ul {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.sum {
		display: flex;
		flex-wrap: wrap;
		gap: 6px 20px;
		margin: 12px 0 0;
		padding-top: 10px;
		border-top: 1px solid var(--line);
	}
	.sum div {
		display: flex;
		flex-direction: column;
	}
	.sum dt {
		font-size: 12px;
		color: var(--muted);
	}
	.sum dd {
		margin: 0;
		font-weight: 600;
	}
	.sum .total {
		margin-inline-start: auto;
		text-align: end;
	}
	.sum .total dd {
		font-size: 20px;
		font-weight: 800;
	}
	.family .sum {
		border-top: none;
		margin-top: 4px;
		padding-top: 0;
	}
	.muted {
		color: var(--muted);
	}
	.small {
		font-size: 13px;
		margin: 8px 0 0;
	}
	.error {
		padding: 8px 12px;
		border-radius: 10px;
		background: var(--surface);
		color: var(--down);
	}
	.primary {
		min-height: 46px;
		padding: 0 20px;
		border: none;
		border-radius: var(--r);
		background: var(--accent);
		color: var(--accent-text);
		font-weight: 700;
		cursor: pointer;
	}
	.primary:disabled {
		opacity: 0.5;
	}
	.empty {
		text-align: center;
		padding: 28px 14px;
	}
	.setup .two {
		display: grid;
		gap: 12px;
		margin: 12px 0;
	}
	@media (min-width: 700px) {
		.setup .two {
			grid-template-columns: 1fr 1fr;
		}
	}
	.who {
		display: flex;
		flex-direction: column;
		gap: 10px;
		padding: 12px;
		border-radius: var(--r);
		background: var(--bg);
		border-inline-start: 4px solid var(--c);
	}
	.who label {
		display: flex;
		flex-direction: column;
		gap: 4px;
		font-size: 13px;
		color: var(--muted);
	}
	.who input,
	.who textarea,
	.sheet textarea {
		box-sizing: border-box;
		width: 100%;
		min-height: 40px;
		padding: 8px 10px;
		border: 1px solid var(--line);
		border-radius: 10px;
		background: var(--surface);
		color: var(--text);
	}
	.colors {
		display: flex;
		gap: 8px;
	}
	.colors button {
		width: 28px;
		height: 28px;
		border: 2px solid transparent;
		border-radius: 50%;
		background: var(--sw);
		background-clip: padding-box;
		cursor: pointer;
	}
	.colors button.on {
		border-color: var(--text);
		box-shadow: inset 0 0 0 2px var(--bg);
	}
	.backdrop {
		position: fixed;
		inset: 0;
		z-index: 20;
		background: rgb(0 0 0 / 0.35);
	}
	.sheet {
		position: fixed;
		inset-inline: 0;
		bottom: 0;
		z-index: 21;
		max-width: 560px;
		margin: 0 auto;
		display: flex;
		flex-direction: column;
		gap: 8px;
		padding: 10px 16px calc(env(safe-area-inset-bottom) + 16px);
		border-radius: 16px 16px 0 0;
		background: var(--surface);
		box-shadow: 0 -10px 30px rgb(0 0 0 / 0.2);
	}
	.sheet header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		min-height: 40px;
	}
	.link {
		border: none;
		background: none;
		font-weight: 600;
		cursor: pointer;
	}
	.lbl {
		margin: 6px 0 0;
		font-size: 13px;
		color: var(--muted);
	}
	.seg {
		display: grid;
		grid-auto-flow: column;
		grid-auto-columns: 1fr;
		gap: 2px;
		padding: 2px;
		border-radius: 10px;
		background: var(--surface-2);
	}
	.seg.wrap {
		grid-auto-flow: row;
	}
	.seg button {
		min-height: 38px;
		border: none;
		border-radius: 8px;
		background: none;
		cursor: pointer;
	}
	.seg button.on {
		background: var(--surface);
		font-weight: 700;
	}
	.danger {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 6px;
		min-height: 44px;
		margin-top: 6px;
		border: none;
		background: none;
		color: var(--down);
		cursor: pointer;
	}
</style>
