<script lang="ts">
	import { onMount } from 'svelte';
	import Plus from '@lucide/svelte/icons/plus';
	import ArrowUp from '@lucide/svelte/icons/arrow-up';
	import ArrowDown from '@lucide/svelte/icons/arrow-down';
	import X from '@lucide/svelte/icons/x';
	import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
	import { BAR_DEFAULT, BAR_MAX, NAV_ITEMS, loadNav, moveInBar, nav, setBar } from '#lib/nav.svelte.js';
	import HelpIcon from '#lib/help/HelpIcon.svelte';
	import { foldable } from '#lib/fold.js';
	import { colorOf, paletteKeys } from '#lib/palette.js';
	import { i18n, monthName, t, type Key } from '#lib/i18n.svelte.js';
	import { fmt, periodOf, type Period } from '#lib/money.js';
	import { api, ui } from '#lib/ui.svelte.js';

	/** Who keeps the budget and with what: the two people (name, colour) and their cards, accounts and cash. */
	interface Person {
		id: number;
		name: string;
		color: string;
	}
	interface Account {
		id: number;
		personId: number;
		kind: 'card' | 'bank' | 'cash';
		name: string;
		joint: boolean;
		archived: boolean;
		last4: string | null;
	}
	let people = $state<Person[]>([]);
	let accounts = $state<Account[]>([]);
	let problem = $state<string | null>(null);
	let draft = $state<{ personId: number; kind: Account['kind']; name: string } | null>(null);
	let showArchived = $state(false);

	// the bar at the bottom: the owner's screens in the owner's order (lib/nav.svelte.ts)
	const barItems = $derived(nav.bar.map((h) => NAV_ITEMS.find((x) => x.href === h)!).filter(Boolean));
	let navCard = $state<HTMLElement | null>(null);
	onMount(() => {
		loadNav();
		// «Настроить панель» of the «Ещё» menu leads here: the section opens even if it was folded
		if (location.hash === '#nav' && navCard) {
			if (navCard.hasAttribute('data-folded')) navCard.querySelector<HTMLElement>('.foldbtn')?.click();
			navCard.scrollIntoView({ block: 'start' });
		}
	});
	const KINDS: Account['kind'][] = ['card', 'bank', 'cash'];
	const dark = typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches;
	const tint = (k: string) => colorOf(k)[dark ? 'dark' : 'light'];

	async function send(body?: Record<string, unknown>) {
		const r = await fetch('/api/setup', body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : undefined).catch(() => null);
		const j = r ? await r.json().catch(() => ({})) : {};
		if (!r?.ok) return (problem = j.message ?? t('error.net')), false;
		people = j.people;
		accounts = j.accounts;
		problem = null;
		return true;
	}
	onMount(() => send());
	// when the family's month starts (owner 3.12.2026: «не календарно, а когда установлено в конфигурации; у меня — 10-го»)
	async function savePeriod(p: Period) {
		try {
			const r = await fetch('/api/setup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'period', ...p }) });
			if (!r.ok) throw new Error((await r.json().catch(() => ({}))).message ?? '');
			ui.setPeriod(p);
			problem = null;
		} catch (e) {
			problem = (e as Error).message || t('settings.title');
		}
	}
	const dm = (iso: string) => iso.slice(5).split('-').reverse().join('.');
	// ── the history carried over from the owner's spreadsheet (stage 3) ─────────
	interface Brief {
		categories: number;
		plan: number;
		fact: number;
		lines: number;
		transfers: number;
		sigCats: string;
		sigLines: string;
	}
	interface Preview {
		months: { month: string; sheet: string; format: string; main: Brief | null; second: Brief | null; warnings: string[] }[];
		skipped: { sheet: string; reason: string }[];
		future: number;
		trips: number;
		stats?: { months: number; categories: number; cells: number; lines: number; goals: number; trips: number; kept: number; copies: number };
	}
	let file = $state<File | null>(null);
	let preview = $state<Preview | null>(null);
	let mainId = $state<number | null>(null);
	let reading = $state(false);
	let importError = $state<string | null>(null);
	/** the sheets to carry over; all of them at first */
	let chosen = $state<Record<string, boolean>>({});
	const picked = $derived((preview?.months ?? []).filter((m) => chosen[m.sheet]));
	/**
	 * A sheet copied from the month before and never filled repeats its numbers: among the chosen months, from the
	 * oldest, such a repeat is not carried over. A month chosen alone is taken whole.
	 */
	const copies = $derived.by(() => {
		const out: Record<string, string[]> = {};
		for (const who of ['main', 'second'] as const) {
			const prev = { sigCats: '', sigLines: '' };
			const from = { sigCats: '', sigLines: '' };
			for (const m of [...picked].reverse()) {
				const b = m[who];
				if (!b) continue;
				for (const k of ['sigCats', 'sigLines'] as const) {
					if (!b[k]) continue;
					if (b[k] === prev[k]) (out[m.sheet] ??= []).push(`copy:${who}:${k === 'sigCats' ? 'cats' : 'lines'}:${from[k]}`);
					else [prev[k], from[k]] = [b[k], m.month];
				}
			}
		}
		return out;
	});
	function choose(which: 'all' | 'last' | 'none') {
		const list = preview?.months ?? [];
		const last = list[0]?.month;
		chosen = Object.fromEntries(list.map((m) => [m.sheet, which === 'all' || (which === 'last' && m.month === last)]));
	}
	const sh = (a: number) => fmt(Math.round(a / 100) * 100, i18n.locale);
	const brief = (b: Brief | null) =>
		b ? [b.categories ? `${b.categories} ${t('import.cats')}, ${t('frame.fact').toLowerCase()} ${sh(b.fact)}` : '', b.lines ? `${b.lines} ${t('import.lines')}` : '', b.transfers ? `${t('import.transfers')}: ${b.transfers}` : ''].filter(Boolean).join(' · ') || '—' : '';
	function warn(w: string): string {
		const m = /^copy:(main|second):(cats|lines):(.*)$/.exec(w);
		if (!m) return `${t('import.check')}: ${w}`;
		return `${t('import.copy')} ${monthName(m[3])} — ${t(m[2] === 'cats' ? 'import.copy.cats' : 'import.copy.lines')}`;
	}
	async function upload(mode: 'preview' | 'apply') {
		if (!file) return;
		reading = true;
		importError = null;
		const second = people.find((p) => p.id !== mainId)?.id;
		const sheets = mode === 'apply' ? `&sheets=${encodeURIComponent(picked.map((m) => m.sheet).join('|'))}` : '';
		const r = await fetch(`/api/import?mode=${mode}&main=${mainId}&second=${second}${sheets}`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: file }).catch(() => null);
		const j = r ? await r.json().catch(() => ({})) : {};
		reading = false;
		if (!r?.ok) return (importError = j.message ?? t('error.net'));
		preview = j;
		if (mode === 'preview') choose('all');
		// the latest month's cards have become accounts: show them above
		else await send();
	}
	function pick(e: Event) {
		file = (e.currentTarget as HTMLInputElement).files?.[0] ?? null;
		preview = null;
		mainId ??= people[0]?.id ?? null;
		upload('preview');
	}

	async function addAccount() {
		if (draft && (await send({ action: 'account', ...draft }))) draft = null;
	}
</script>

<h1>{t('settings.title')}</h1>
{#if problem}<p class="error" role="alert">{problem}</p>{/if}

<section class="card langcard" use:foldable={'set:lang'}>
	<h2>{t('settings.lang')}</h2>
	<div class="langs" role="radiogroup" aria-label={t('settings.lang')}>
		<button role="radio" aria-checked={i18n.lang === 'ru'} class:on={i18n.lang === 'ru'} onclick={() => i18n.set('ru')}>Русский</button>
		<button role="radio" aria-checked={i18n.lang === 'he'} class:on={i18n.lang === 'he'} onclick={() => i18n.set('he')}>עברית</button>
	</div>
</section>

<section class="card" id="nav" bind:this={navCard} use:foldable={'set:nav'}>
	<h2>{t('settings.nav')} <HelpIcon topic="settings.nav" /></h2>
	<p class="muted">{t('nav.hint')}</p>
	<ol class="bar">
		{#each barItems as m, i (m.href)}
			<li>
				<span class="bic"><m.icon size={20} /></span><span class="bnm">{m.label()}</span>
				<button class="ib" aria-label="{t('nav.up')}: {m.label()}" title={t('nav.up')} disabled={i === 0} onclick={() => moveInBar(i, -1)}><ArrowUp size={18} /></button>
				<button class="ib" aria-label="{t('nav.down')}: {m.label()}" title={t('nav.down')} disabled={i === barItems.length - 1} onclick={() => moveInBar(i, 1)}><ArrowDown size={18} /></button>
				<button class="ib" aria-label="{t('nav.remove')}: {m.label()}" title={t('nav.remove')} disabled={barItems.length === 1} onclick={() => setBar(nav.bar.filter((h) => h !== m.href))}><X size={18} /></button>
			</li>
		{/each}
		<li class="morei"><span class="bic">⋯</span><span class="bnm">{t('nav.more')}</span></li>
	</ol>
	{#if nav.bar.length < BAR_MAX}
		<p class="muted">{t('nav.add')}</p>
		<div class="addbar">
			{#each NAV_ITEMS.filter((x) => !nav.bar.includes(x.href)) as m (m.href)}
				<button onclick={() => setBar([...nav.bar, m.href])}><Plus size={14} /><m.icon size={16} /> {m.label()}</button>
			{/each}
		</div>
	{:else}
		<p class="muted">{t('nav.full')}</p>
	{/if}
	{#if nav.bar.join() !== BAR_DEFAULT.join()}<button class="plainlink" onclick={() => setBar([...BAR_DEFAULT])}><RotateCcw size={14} /> {t('nav.reset')}</button>{/if}
</section>

<section class="card" use:foldable={'set:period'}>
	<h2>{t('settings.period')} <HelpIcon topic="settings.period" /></h2>
	<div class="period">
		<label>{t('period.day')}
			<select value={ui.period.day} onchange={(e) => savePeriod({ ...ui.period, day: Number(e.currentTarget.value) })}>
				{#each Array.from({ length: 28 }, (_, i) => i + 1) as n (n)}<option value={n}>{n}</option>{/each}
			</select>
		</label>
		{#if ui.period.day > 1}
			<div class="langs" role="radiogroup" aria-label={t('period.naming')}>
				<button role="radio" aria-checked={ui.period.naming === 'start'} class:on={ui.period.naming === 'start'} onclick={() => savePeriod({ ...ui.period, naming: 'start' })}>{t('period.start')}</button>
				<button role="radio" aria-checked={ui.period.naming === 'end'} class:on={ui.period.naming === 'end'} onclick={() => savePeriod({ ...ui.period, naming: 'end' })}>{t('period.end')}</button>
			</div>
		{/if}
	</div>
	<p class="muted">{t('period.now')} <b>{monthName(ui.now)}</b>: <span class="num">{dm(periodOf(ui.now, ui.period).from)} – {dm(periodOf(ui.now, ui.period).to)}</span></p>
</section>

<section class="card" use:foldable={'set:people'}>
	<h2>{t('settings.people')} <HelpIcon topic="settings.people" /></h2>
	{#each people as p (p.id)}
		<div class="prow" style:--c={tint(p.color)}>
			<span class="dot"></span>
			<input value={p.name} maxlength="40" aria-label={t('setup.name')} onchange={(e) => send({ action: 'person', id: p.id, name: e.currentTarget.value })} />
			<div class="colors" role="radiogroup" aria-label={p.name}>
				{#each paletteKeys as k (k)}
					<button role="radio" aria-checked={p.color === k} class:on={p.color === k} style:--sw={tint(k)} aria-label={colorOf(k).name[i18n.lang === 'he' ? 1 : 0]} onclick={() => send({ action: 'person', id: p.id, color: k })}></button>
				{/each}
			</div>
		</div>
	{/each}
</section>

<section class="card" use:foldable={'set:accounts'}>
	<h2>{t('settings.accounts')} <HelpIcon topic="settings.accounts" /></h2>
	<p class="muted">{t('settings.accounts.hint')}</p>
	{#each people as p (p.id)}
		{@const list = accounts.filter((a) => a.personId === p.id && (showArchived || !a.archived))}
		<div class="owner" style:--c={tint(p.color)}>
			<h3><span class="dot"></span>{p.name}<button class="add" aria-label="{t('settings.add')}: {p.name}" onclick={() => (draft = { personId: p.id, kind: 'card', name: '' })}><Plus size={16} /></button></h3>
			{#each list as a (a.id)}
				<div class="arow" class:archived={a.archived}>
					<select value={a.kind} aria-label={t('kind.card')} onchange={(e) => send({ action: 'account', id: a.id, kind: e.currentTarget.value })}>
						{#each KINDS as k (k)}<option value={k}>{t(`kind.${k}` as Key)}</option>{/each}
					</select>
					<input value={a.name} maxlength="80" aria-label={t('acc.name')} onchange={(e) => send({ action: 'account', id: a.id, name: e.currentTarget.value })} />
					{#if a.kind === 'card'}<input class="last4" value={a.last4 ?? ''} inputmode="numeric" maxlength="4" placeholder="••••" aria-label={t('acc.last4')} title={t('acc.last4')} onchange={(e) => send({ action: 'account', id: a.id, last4: e.currentTarget.value.trim() || null })} />{/if}
					<label class="joint"><input type="checkbox" checked={a.joint} onchange={(e) => send({ action: 'account', id: a.id, joint: e.currentTarget.checked })} /> {t('acc.joint')}</label>
					<button class="link" onclick={() => send({ action: 'account', id: a.id, archived: !a.archived })}>{a.archived ? t('acc.restore') : t('acc.archive')}</button>
				</div>
			{/each}
			{#if draft && draft.personId === p.id}
				{@const d = draft}
				<div class="arow new">
					<select bind:value={d.kind} aria-label={t('kind.card')}>
						{#each KINDS as k (k)}<option value={k}>{t(`kind.${k}` as Key)}</option>{/each}
					</select>
					<!-- svelte-ignore a11y_autofocus -->
					<input bind:value={d.name} maxlength="80" placeholder={t('acc.name')} aria-label={t('acc.name')} autofocus onkeydown={(e) => e.key === 'Enter' && d.name.trim() && addAccount()} />
					<button class="primary" disabled={!d.name.trim()} onclick={addAccount}>{t('settings.add')}</button>
					<button class="link" onclick={() => (draft = null)}>{t('cancel')}</button>
				</div>
			{/if}
		</div>
	{/each}
	{#if accounts.some((a) => a.archived)}
		<label class="joint"><input type="checkbox" bind:checked={showArchived} /> {t('acc.archived')}</label>
	{/if}
</section>

<section class="card" use:foldable={'set:import'}>
	<h2>{t('import.title')} <HelpIcon topic="settings.import" /></h2>
	<p class="muted">{t('import.lead')} {t('import.rule')}</p>
	<div class="arow">
		<label class="filebtn"><input type="file" accept=".xlsx" onchange={pick} />{t('import.choose')}</label>
		{#if file}<span class="muted">{file.name}</span>{/if}
		{#if reading}<span class="muted">{t('import.reading')}</span>{/if}
	</div>
	{#if importError}<p class="error" role="alert">{importError}</p>{/if}
	{#if preview}
		{@const p = preview}
		{@const main = people.find((x) => x.id === mainId)}
		{@const second = people.find((x) => x.id !== mainId)}
		<label class="joint">{t('import.main')}
			<select bind:value={mainId} disabled={!!p.stats}>
				{#each people as x (x.id)}<option value={x.id}>{x.name}</option>{/each}
			</select>
		</label>
		{#if p.stats}
			<p class="done">{t('import.done')}: {p.stats.months} {t('report.months').toLowerCase()}, {p.stats.categories} {t('import.cats')}, {p.stats.lines} {t('import.lines')}.{#if p.stats.kept} {t('import.kept')}: {p.stats.kept}.{/if}</p>
		{:else}
			<button class="primary" disabled={reading || !picked.length} onclick={() => upload('apply')}>{t('import.apply')} · {picked.length}</button>
			<span class="arow">
				<button class="link" onclick={() => choose('last')}>{t('import.onlyLast')}</button>
				<button class="link" onclick={() => choose('all')}>{t('import.all')}</button>
				<button class="link" onclick={() => choose('none')}>{t('import.none')}</button>
			</span>
		{/if}
		<div class="scroll">
			<table>
				<thead><tr><th>{t('import.month')}</th><th>{main?.name}</th><th>{second?.name}</th></tr></thead>
				<tbody>
					{#each p.months as m (m.sheet)}
						<tr>
							<th><label class="pickrow"><input type="checkbox" bind:checked={chosen[m.sheet]} disabled={!!p.stats} /> {monthName(m.month)}</label>{#if m.sheet !== `${m.month.slice(5)}-${m.month.slice(0, 4)}`}<small> · {m.sheet}</small>{/if}</th>
							<td>{brief(m.main)}</td>
							<td>{brief(m.second)}</td>
						</tr>
						{#each [...new Set([...m.warnings, ...(chosen[m.sheet] ? (copies[m.sheet] ?? []) : [])])] as w (w)}<tr class="warnrow"><td colspan="3">{warn(w)}</td></tr>{/each}
					{/each}
				</tbody>
			</table>
		</div>
		{#if p.future}<p class="muted">{t('import.future')}: {p.stats ? p.stats.goals : p.future}</p>{/if}
		{#if p.trips}<p class="muted">{t('import.trips')}: {p.stats ? p.stats.trips : p.trips}</p>{/if}
		{#if p.skipped.length}<p class="muted">{t('import.skipped')}: {p.skipped.map((x) => x.sheet).join(', ')}</p>{/if}
	{/if}
</section>

<style>
	.period {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-end;
		gap: 12px;
		margin: 8px 0;
	}
	.period label {
		display: flex;
		flex-direction: column;
		gap: 4px;
		font-size: 13px;
		color: var(--muted);
	}
	.period select {
		min-height: 40px;
		padding: 0 10px;
		border: 1px solid var(--line);
		border-radius: 10px;
		background: var(--bg);
		color: var(--text);
	}
	h1 {
		margin: 8px 0 12px;
		font-size: 26px;
	}
	.card {
		margin-bottom: 12px;
		padding: 12px 14px;
		border-radius: var(--r);
		background: var(--surface);
	}
	h2 {
		margin: 0 0 8px;
		font-size: 18px;
	}
	h3 {
		display: flex;
		align-items: center;
		gap: 8px;
		margin: 14px 0 6px;
		font-size: 15px;
	}
	.muted {
		margin: 0;
		font-size: 13px;
		color: var(--muted);
	}
	.dot {
		flex: none;
		width: 10px;
		height: 10px;
		border-radius: 50%;
		background: var(--c);
	}
	.prow,
	.arow {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px;
		padding: 4px 0;
	}
	.owner {
		padding-inline-start: 10px;
		border-inline-start: 4px solid var(--c);
	}
	input:not([type='checkbox']),
	select {
		box-sizing: border-box;
		min-height: 40px;
		padding: 0 10px;
		border: 1px solid var(--line);
		border-radius: 10px;
		background: var(--bg);
	}
	.prow input,
	.arow input:not([type='checkbox']) {
		flex: 1;
		min-width: 9em;
	}
	.arow input.last4 {
		flex: none;
		width: 4.5em;
		min-width: 0;
		text-align: center;
	}
	.archived input,
	.archived select {
		opacity: 0.55;
	}
	.joint {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		font-size: 13px;
		color: var(--muted);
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
		box-shadow: inset 0 0 0 2px var(--surface);
	}
	.add {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 28px;
		height: 28px;
		border: none;
		border-radius: 8px;
		background: var(--surface-2);
		cursor: pointer;
	}
	.link {
		min-height: 36px;
		border: none;
		background: none;
		color: var(--muted);
		font-size: 13px;
		cursor: pointer;
	}
	.primary {
		min-height: 40px;
		padding: 0 14px;
		border: none;
		border-radius: 10px;
		background: var(--accent);
		color: var(--accent-text);
		font-weight: 700;
		cursor: pointer;
	}
	.primary:disabled {
		opacity: 0.5;
	}
	.error {
		color: var(--down);
	}
	.langcard {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
	}
	.langcard h2 {
		margin: 0;
	}
	.langs {
		display: flex;
		gap: 2px;
		padding: 2px;
		border-radius: 10px;
		background: var(--surface-2);
	}
	.langs button {
		min-height: 36px;
		padding: 0 14px;
		border: none;
		border-radius: 8px;
		background: none;
		color: var(--muted);
		cursor: pointer;
	}
	.bar {
		margin: 8px 0;
		padding: 0;
		list-style: none;
		counter-reset: bar;
	}
	.bar li {
		display: flex;
		align-items: center;
		gap: 8px;
		min-height: 44px;
		border-bottom: 1px solid var(--line);
	}
	.bar li:last-child {
		border-bottom: none;
	}
	.bic {
		display: grid;
		place-items: center;
		flex: none;
		width: 34px;
		height: 34px;
		border-radius: 10px;
		background: var(--surface-2);
	}
	.bnm {
		flex: 1;
		min-width: 0;
	}
	.morei {
		color: var(--muted);
	}
	.ib {
		display: grid;
		place-items: center;
		width: 36px;
		height: 36px;
		padding: 0;
		border: 1px solid var(--line);
		border-radius: 10px;
		background: none;
		color: var(--text);
		cursor: pointer;
	}
	.ib:disabled {
		opacity: 0.3;
		cursor: default;
	}
	.addbar {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		margin: 6px 0 8px;
	}
	.addbar button,
	.plainlink {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		min-height: 36px;
		padding: 0 12px;
		border: 1px solid var(--line);
		border-radius: 999px;
		background: none;
		color: var(--text);
		font-size: 14px;
		cursor: pointer;
	}
	.plainlink {
		border: none;
		padding: 0;
		color: var(--muted);
		text-decoration: underline;
	}
	.langs button.on {
		background: var(--surface);
		color: var(--text);
		font-weight: 700;
	}
	.filebtn {
		display: inline-flex;
		align-items: center;
		min-height: 40px;
		padding: 0 14px;
		border: 1px solid var(--line);
		border-radius: 10px;
		cursor: pointer;
	}
	.filebtn input {
		position: absolute;
		width: 1px;
		height: 1px;
		opacity: 0;
	}
	.done {
		font-weight: 600;
		color: var(--up);
	}
	.scroll {
		max-height: 420px;
		margin: 10px 0;
		overflow: auto;
		border: 1px solid var(--line);
		border-radius: 10px;
	}
	table {
		width: 100%;
		border-collapse: collapse;
		font-size: 13px;
	}
	th,
	td {
		padding: 6px 10px;
		text-align: start;
		vertical-align: top;
		border-top: 1px solid var(--line);
		font-weight: 400;
	}
	thead th {
		position: sticky;
		top: 0;
		border-top: none;
		background: var(--surface-2);
		font-weight: 700;
	}
	tbody th {
		white-space: nowrap;
		font-weight: 600;
	}
	.pickrow {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		cursor: pointer;
	}
	.warnrow td {
		border-top: none;
		padding-top: 0;
		color: var(--muted);
		font-style: italic;
	}
</style>
