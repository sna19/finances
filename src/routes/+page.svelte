<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { replaceState } from '$app/navigation';
	import Plus from '@lucide/svelte/icons/plus';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import Check from '@lucide/svelte/icons/check';
	import FileSpreadsheet from '@lucide/svelte/icons/file-spreadsheet';
	import BalanceRow from '#lib/BalanceRow.svelte';
	import Money from '#lib/Money.svelte';
	import LineRow from '#lib/LineRow.svelte';
	import HelpIcon from '#lib/help/HelpIcon.svelte';
	import { foldable } from '#lib/fold.js';
	import MonthNav from '#lib/MonthNav.svelte';
	import ViewSwitch from '#lib/ViewSwitch.svelte';
	import MonthPad from '#lib/MonthPad.svelte';
	import { api, ui } from '#lib/ui.svelte.js';
	import { CARRIES, familyBalance, isTransfer, personBalance, withoutTransfers, type Line, type PersonBalance, type Section } from '#lib/balance.js';
	import { fmt, isMonth } from '#lib/money.js';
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
		/** what each card of the month's statements charges */
		bills?: { accountId: number; personId: number; card: string; amount: number }[];
		/** the month's notepad, the same for both people */
		pad?: string | null;
	}
	let month = $state(ui.month);
	let data = $state<Data | null>(null);
	let problem = $state<string | null>(null);
	const view = $derived(ui.view);
	let more = $state<Line | null>(null);
	let note = $state('');

	/** the money the two pass to each other: in the balance, or each one's own money alone (owner 10.12.2026) */
	let transfers = $state(true);
	const counted = $derived(data ? (transfers ? data.lines : withoutTransfers(data.lines)) : []);
	const hidden = $derived(transfers || !data ? [] : data.lines.filter(isTransfer));
	const balances = $derived(data ? data.people.map((p) => personBalance(p.id, counted)) : []);
	const family = $derived(familyBalance(balances));
	const shown = $derived(view === 'all' ? balances : balances.filter((b) => b.personId === view));
	const person = (id: number | null) => data?.people.find((p) => p.id === id);
	const firstRun = $derived(!!data && !data.accounts.length && !data.months.length);
	const dark = $derived({ on: ui.dark });

	/**
	 * The cards' bills from the month's statements (the owner, 6.12.2026: «в тот момент когда я вставил реальные
	 * карточки, мне нужно взять из них данные»): a card's line beside what its statement charges. A card with two lines
	 * or more is not compared — which of them is the bill only the owner knows.
	 */
	const cardLines = (accountId: number) => (data?.lines ?? []).filter((l) => l.section === 'cards' && l.accountId === accountId);
	const billOfLine = (l: Line) => {
		if (l.section !== 'cards' || l.accountId === null || cardLines(l.accountId).length !== 1) return null;
		return data?.bills?.find((b) => b.accountId === l.accountId)?.amount ?? null;
	};
	const bills = $derived(
		(data?.bills ?? [])
			.filter((b) => view === 'all' || b.personId === view)
			.map((b) => {
				const mine = cardLines(b.accountId);
				return { ...b, name: data?.accounts.find((a) => a.id === b.accountId)?.name ?? `••${b.card}`, line: mine.length === 1 ? mine[0].amount : mine.length ? null : undefined, many: mine.length > 1 };
			})
	);
	const billsOff = $derived(bills.filter((b) => !b.many && b.line !== b.amount));
	/** the cards together (the owner 6.12.2026: «в конце добавить строчку ИТОГО»): every line of these cards in the balance, every statement */
	const billsTotal = $derived({
		line: bills.reduce((n, b) => n + cardLines(b.accountId).reduce((k, l) => k + (l.amount ?? 0), 0), 0),
		amount: bills.reduce((n, b) => n + b.amount, 0)
	});
	let billsBusy = $state(false);
	async function takeBills(accountId?: number) {
		billsBusy = true;
		try {
			const r = await api('/api/lines', { action: 'bills', month, accountId });
			data = r;
			problem = null;
		} catch (e) {
			problem = (e as Error).message;
		} finally {
			billsBusy = false;
		}
	}

	/**
	 * How the month is laid out (owner 1.12.2026: «множество цифр, всё пересекается… дай несколько вариантов»): a
	 * ledger — every line, two columns; sections — totals first, the lines by a tap; side by side — the two people
	 * in one table. The former layout stays beside them until one is chosen.
	 */
	const LAYOUTS = ['ledger', 'cards', 'matrix', 'classic'] as const;
	type Layout = (typeof LAYOUTS)[number];
	let layout = $state<Layout>('ledger');
	let showRun = $state(false);
	let wide = $state(false);
	let opened = $state<Record<string, boolean>>({});
	let matrixOpen = $state<Section | null>(null);
	/** the order a month is read in: what there was, what came, what went */
	const FLOW: Section[] = ['start', 'income', 'cards', 'standing', 'bank', 'other'];
	const isOpen = (pid: number, sec: Section) => opened[`${pid}:${sec}`] ?? sec === 'cards';
	const toggle = (pid: number, sec: Section) => (opened[`${pid}:${sec}`] = !isOpen(pid, sec));
	function setLayout(l: Layout, run = showRun, tr = transfers) {
		layout = l;
		showRun = run;
		transfers = tr;
		try {
			localStorage.setItem('finances-balance-layout', JSON.stringify({ layout: l, run, transfers: tr }));
		} catch {
			/* a private window: until the page is closed */
		}
	}
	const sectionOf = (b: PersonBalance, sec: Section) => b.sections.find((x) => x.section === sec)!;
	/** a section's own money, without what only passed between the two */
	const ownTotal = (b: PersonBalance, sec: Section) => sectionOf(b, sec).rows.filter((r) => !r.mirror && r.line.transferTo === null).reduce((n, r) => n + r.value, 0);
	const biggest = (b: PersonBalance) => Math.max(1, ...b.sections.map((x) => Math.abs(x.total)));

	async function savePad(html: string) {
		const m = month;
		const r = await api('/api/month', { action: 'pad', month: m, pad: html });
		if (data && data.month === m) data.pad = r.pad;
	}

	async function load(m = month) {
		try {
			data = await api(`/api/month?m=${m}`);
			month = ui.month = m;
			problem = null;
			replaceState(`/?m=${m}`, {});
		} catch (e) {
			problem = (e as Error).message;
		}
	}
	onMount(() => {
		try {
			const v = JSON.parse(localStorage.getItem('finances-balance-layout') ?? '{}');
			if ((LAYOUTS as readonly string[]).includes(v.layout)) layout = v.layout;
			showRun = v.run === true;
			transfers = v.transfers !== false;
		} catch {
			/* nothing remembered */
		}
		const mq = window.matchMedia('(min-width: 700px)');
		wide = mq.matches;
		mq.addEventListener('change', (e) => (wide = e.matches));
		const m = page.url.searchParams.get('m');
		load(isMonth(m) ? m : ui.month);
	});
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

{#snippet tiles(b: { start: number; income: number; spent: number })}
	<dl class="tiles">
		{#if b.start}<div><dt>{t('sum.start')}</dt><dd><Money value={b.start} /></dd></div>{/if}
		<div><dt>{t('sum.income')}</dt><dd><Money value={b.income} /></dd></div>
		<div><dt>{t('sum.spent')}</dt><dd><Money value={-b.spent} /></dd></div>
	</dl>
{/snippet}

{#snippet personHead(b: PersonBalance)}
	{@const p = person(b.personId)}
	<header class="ph">
		<h2><span class="dot"></span><span class="pname">{p?.name}</span> <HelpIcon topic="balance.sections" /></h2>
		<span class="bal"><small>{t('sum.balance')}</small><b><Money value={b.balance} sign tone /></b></span>
	</header>
{/snippet}

{#snippet lineList(b: PersonBalance, sec: Section, running: boolean)}
	<ul class="lines">
		{#each sectionOf(b, sec).rows as r (r.line.id + (r.mirror ? 'm' : ''))}
			<div data-line={r.line.id} style="display: contents">
				<BalanceRow row={r} {running} other={person(r.mirror ? r.line.personId : r.line.transferTo)?.name} bill={r.mirror ? null : billOfLine(r.line)} onBill={() => takeBills(r.line.accountId ?? undefined)} onEdit={(patch) => edit(r.line.id, patch)} onMore={() => openMore(r.line)} />
			</div>
		{/each}
	</ul>
{/snippet}

{#snippet emptyAdds(b: PersonBalance)}
	{@const empty = b.sections.filter((x) => !x.rows.length)}
	{#if empty.length}
		<div class="adds">
			{#each empty as e (e.section)}<button onclick={() => add(b.personId, e.section)}><Plus size={14} /> {t(`sec.${e.section}` as Key)}</button>{/each}
		</div>
	{/if}
{/snippet}

<!-- A · the ledger: every line in two columns, the section's total in its heading -->
{#snippet ledger(b: PersonBalance)}
	<section class="person calm" style:--c={tint(person(b.personId))} aria-label={person(b.personId)?.name} use:foldable={`bal:p${b.personId}`}>
		{@render personHead(b)}
		{@render tiles(b)}
		{#each b.sections.filter((x) => x.rows.length) as sec (sec.section)}
			<div class="lsec">
				<h3>
					<span class="sname">{t(`sec.${sec.section}` as Key)}</span>
					<span class="stot"><Money value={sec.total} /></span>
					<button aria-label="{t('line.add')}: {t(`sec.${sec.section}` as Key)}" onclick={() => add(b.personId, sec.section)}><Plus size={15} /></button>
				</h3>
				{@render lineList(b, sec.section, showRun && wide)}
				{#if showRun && !wide}<p class="after"><span>{t('layout.after')}</span> <Money value={sec.rows.at(-1)?.running ?? 0} tone={(sec.rows.at(-1)?.running ?? 0) < 0} /></p>{/if}
			</div>
		{/each}
		{@render emptyAdds(b)}
	</section>
{/snippet}

<!-- B · sections: the totals first, each one's lines by a tap -->
{#snippet cards(b: PersonBalance)}
	{@const top = biggest(b)}
	<section class="person calm" style:--c={tint(person(b.personId))} aria-label={person(b.personId)?.name} use:foldable={`bal:p${b.personId}`}>
		{@render personHead(b)}
		<ul class="flow">
			{#each FLOW.map((x) => sectionOf(b, x)).filter((x) => x.rows.length) as sec (sec.section)}
				{@const on = isOpen(b.personId, sec.section)}
				<li class:on>
					<button class="frow" aria-expanded={on} onclick={() => toggle(b.personId, sec.section)}>
						<span class="chev"><ChevronDown size={16} /></span>
						<span class="fname">{t(`sec.${sec.section}` as Key)} <small>{sec.rows.length}</small></span>
						<span class="ftot"><Money value={sec.total} sign={sec.total > 0} /></span>
						<span class="fbar"><i class:plus={sec.total > 0} style:width="{Math.max(1.5, (Math.abs(sec.total) / top) * 100)}%"></i></span>
					</button>
					{#if on}
						<div class="fbody">
							{@render lineList(b, sec.section, false)}
							<button class="addline" onclick={() => add(b.personId, sec.section)}><Plus size={14} /> {t('line.add')}</button>
						</div>
					{/if}
				</li>
			{/each}
		</ul>
		{@render emptyAdds(b)}
	</section>
{/snippet}

<!-- C · side by side: the two people and the family in one table, whole shekels; a row opens its lines -->
{#snippet matrix()}
	{@const inside = balances.map((b) => b.received - b.passed)}
	<section class="card mx">
		<table>
			<thead>
				<tr>
					<th><HelpIcon topic="balance.family" /></th>
					{#each balances as b (b.personId)}<th style:--c={tint(person(b.personId))}><span class="dot"></span>{person(b.personId)?.name}</th>{/each}
					<th>{t('view.all')}</th>
				</tr>
			</thead>
			<tbody>
				{#each FLOW.filter((x) => balances.some((b) => sectionOf(b, x).rows.length)) as sec (sec)}
					<tr class:on={matrixOpen === sec} onclick={() => (matrixOpen = matrixOpen === sec ? null : sec)}>
						<th><button aria-expanded={matrixOpen === sec}><span class="chev"><ChevronDown size={14} /></span>{t(`sec.${sec}` as Key)}</button></th>
						{#each balances as b (b.personId)}<td><Money value={ownTotal(b, sec) || null} cents="none" /></td>{/each}
						<td class="fam"><Money value={balances.reduce((n, b) => n + ownTotal(b, sec), 0) || null} cents="none" /></td>
					</tr>
				{/each}
				{#if family.inside}
					<tr class="inside">
						<th>{t('layout.inside')}</th>
						{#each inside as x, i (i)}<td><Money value={x || null} sign cents="none" /></td>{/each}
						<td class="fam"><Money value={null} /></td>
					</tr>
				{/if}
			</tbody>
			<tfoot>
				<tr>
					<th>{t('sum.balance')}</th>
					{#each balances as b (b.personId)}<td><Money value={b.balance} sign tone cents="none" /></td>{/each}
					<td class="fam"><Money value={family.balance} sign tone cents="none" /></td>
				</tr>
			</tfoot>
		</table>
		<p class="muted small">{t('layout.rounded')}</p>
	</section>
	{#if matrixOpen}
		{@const sec = matrixOpen}
		<div class="blocks" class:two={balances.length > 1}>
			{#each balances as b (b.personId)}
				<section class="person calm" style:--c={tint(person(b.personId))} aria-label={person(b.personId)?.name} use:foldable={`bal:p${b.personId}`}>
					<header class="ph">
						<h2><span class="dot"></span><span class="pname">{person(b.personId)?.name}</span> <small class="secname">{t(`sec.${sec}` as Key)}</small></h2>
						<span class="bal"><b><Money value={sectionOf(b, sec).total} /></b></span>
					</header>
					{@render lineList(b, sec, false)}
					<button class="addline" onclick={() => add(b.personId, sec)}><Plus size={14} /> {t('line.add')}</button>
				</section>
			{/each}
		</div>
	{/if}
{/snippet}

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
	<section class="person" style:--c={tint(p)} aria-label={p?.name} use:foldable={`bal:p${p?.id ?? 0}`}>
		<header>
			<h2><span class="dot"></span>{p?.name} <HelpIcon topic="balance.sections" /></h2>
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
		<h1>{t('balance.title')} <HelpIcon topic="balance.screen" /></h1>
		<p class="remind">{t('balance.remind')}</p>
	</div>
	<MonthNav {month} onGo={load} />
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
	<ViewSwitch people={data.people} />

	<MonthPad {month} value={data.pad ?? null} onSave={savePad} />
	{#if !data.lines.length}
		<section class="card empty">
			<h2>{t('month.empty')}</h2>
			<p class="muted">{data.source ? `${t('month.from')} ${monthName(data.source)}.` : t('month.fromAccounts')}</p>
			<button class="primary" onclick={start}>{t('month.start')}</button>
		</section>
	{:else}
		{#if bills.length}
			<section class="card bills" use:foldable={'bal:bills'} aria-label={t('bills.title')}>
				<header class="bh">
					<h2><FileSpreadsheet size={18} /> {t('bills.title')} <HelpIcon topic="balance.bills" /></h2>
					{#if billsOff.length}<button class="primary" disabled={billsBusy} onclick={() => takeBills()}>{t('bills.takeAll')} · {billsOff.length}</button>{:else}<span class="ok"><Check size={15} /> {t('bills.same')}</span>{/if}
				</header>
				<table class="btable">
					<thead><tr><th>{t('bills.card')}</th><th class="n">{t('bills.inBalance')}</th><th class="n">{t('bills.inStatement')}</th><th class="n">{t('bills.diff')}</th></tr></thead>
					<tbody>
						{#each bills as b (b.accountId)}
							<tr class:off={!b.many && b.line !== b.amount}>
								<td><span class="dot" style:--c={tint(person(b.personId))}></span><bdi>{b.name}</bdi> <small class="num">••{b.card}</small></td>
								<td class="n">{#if b.many}<small>{t('bills.many')}</small>{:else}<Money value={b.line ?? null} />{/if}</td>
								<td class="n"><Money value={b.amount} /></td>
								<td class="n">{#if !b.many && b.line !== b.amount}<Money value={b.amount - (b.line ?? 0)} sign />{:else if !b.many}<Check size={15} class="okc" />{/if}</td>
							</tr>
						{/each}
					</tbody>
					{#if bills.length > 1}
						<tfoot>
							<tr class:off={billsTotal.line !== billsTotal.amount}>
								<td>{t('frame.total')}</td>
								<td class="n"><Money value={billsTotal.line} /></td>
								<td class="n"><Money value={billsTotal.amount} /></td>
								<td class="n">{#if billsTotal.line !== billsTotal.amount}<Money value={billsTotal.amount - billsTotal.line} sign />{:else}<Check size={15} class="okc" />{/if}</td>
							</tr>
						</tfoot>
					{/if}
				</table>
				<p class="muted small">{t('bills.hint')} <a href="/statements?m={month}">{t('stm.title')}</a></p>
			</section>
		{/if}
		<div class="chooser" role="radiogroup" aria-label={t('layout.label')}>
			<span class="clabel">{t('layout.label')} <HelpIcon topic="balance.layout" size={16} /></span>
			{#each LAYOUTS as l (l)}<button role="radio" aria-checked={layout === l} class:on={layout === l} onclick={() => setLayout(l)}>{t(`layout.${l}` as Key)}</button>{/each}
			{#if layout === 'ledger'}<label class="runsw"><input type="checkbox" checked={showRun} onchange={(e) => setLayout(layout, e.currentTarget.checked)} /> {t('layout.running')}</label>{/if}
		</div>
		{#if data.people.length > 1 && (data.lines.some(isTransfer) || !transfers)}
			<!-- the owner 10.12.2026: «в баланс… увидеть без и с переводами — это даёт более точную картину» -->
			<div class="chooser" role="radiogroup" aria-label={t('bal.transfers')}>
				<span class="clabel">{t('bal.transfers')} <HelpIcon topic="balance.transfers" size={16} /></span>
				<button role="radio" aria-checked={transfers} class:on={transfers} onclick={() => setLayout(layout, showRun, true)}>{t('bal.transfers.with')}</button>
				<button role="radio" aria-checked={!transfers} class:on={!transfers} onclick={() => setLayout(layout, showRun, false)}>{t('bal.transfers.without')}</button>
			</div>
			{#if hidden.length}
				<p class="muted small hidden-tr">{t('bal.transfers.hidden')}: {hidden.length} · <Money value={hidden.reduce((n, l) => n + (l.amount ?? 0), 0)} /></p>
			{/if}
		{/if}
		{#if layout === 'classic'}
			{#if view === 'all'}
				<section class="card family" use:foldable={'bal:family'}>
					<h2>{t('sum.family')} <HelpIcon topic="balance.family" /></h2>
					{@render summary(family)}
					{#if family.inside}<p class="muted small">{t('sum.inside')}: <span class="num">{fmt(family.inside, i18n.locale)}</span></p>{/if}
				</section>
			{/if}
			<div class="blocks" class:two={shown.length > 1}>
				{#each shown as b (b.personId)}{@render block(b)}{/each}
			</div>
		{:else if layout === 'matrix' && view === 'all' && balances.length > 1}
			{@render matrix()}
		{:else}
			{#if view === 'all'}
				<section class="card calm" use:foldable={'bal:family'}>
					<header class="ph">
						<h2>{t('sum.family')} <HelpIcon topic="balance.family" /></h2>
						<span class="bal"><small>{t('sum.balance')}</small><b><Money value={family.balance} sign tone /></b></span>
					</header>
					{@render tiles(family)}
					{#if family.inside}<p class="muted small">{t('sum.inside')}: <Money value={family.inside} /></p>{/if}
				</section>
			{/if}
			<div class="blocks" class:two={shown.length > 1}>
				{#each shown as b (b.personId)}{#if layout === 'ledger'}{@render ledger(b)}{:else}{@render cards(b)}{/if}{/each}
			</div>
		{/if}
	{/if}
{/if}

{#if more}
	{@const l = more}
	{@const others = (data?.people ?? []).filter((p) => p.id !== l.personId)}
	<div class="backdrop" role="presentation" onclick={() => (more = null)}></div>
	<div class="sheet" role="dialog" aria-label={l.label || t('line.more')}>
		<header><b>{l.label || t('line.more')}</b><button class="link" onclick={() => (more = null)}>{t('done')}</button></header>
		{#if l.expr && l.expr !== String((l.amount ?? 0) / 100)}<p class="muted small">{t('line.breakdown')}: <span class="num">{l.expr}</span></p>{/if}
		{#if (l.section === 'income' || l.section === 'start') && (data?.people.length ?? 0) > 1}
			<!-- the owner 10.12.2026: «на счету уже отложены деньги… в балансе я уже добавил эту сумму в плюс» -->
			<div class="covers">
				<label class="settles"><input type="checkbox" checked={l.covers} onchange={(e) => patchMore({ covers: e.currentTarget.checked })} /> {t('line.covers')}</label>
				<HelpIcon topic="balance.covers" size={16} />
			</div>
			<p class="muted small">{t('line.covers.hint')}</p>
		{/if}
		{#if l.section !== 'income' && l.section !== 'start'}
			<p class="lbl">{t('line.transfer')} <HelpIcon topic="balance.transfer" size={16} /></p>
			<div class="seg wrap">
				<button class:on={l.transferTo === null} onclick={() => patchMore({ transferTo: null })}>{t('line.transfer.none')}</button>
				{#each others as p (p.id)}<button class:on={l.transferTo === p.id} onclick={() => patchMore({ transferTo: p.id })}>{p.name}</button>{/each}
			</div>
			<p class="muted small">{t('line.transfer.hint')}</p>
			{#if l.transferTo !== null}
				<label class="settles"><input type="checkbox" checked={l.settles} onchange={(e) => patchMore({ settles: e.currentTarget.checked })} /> {t('line.settles')}</label>
			{/if}
		{/if}
		<p class="lbl">{t('line.carry')} <HelpIcon topic="balance.carry" size={16} /></p>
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
	/* ── the calmer layouts (1.12.2026) ───────────────────────────────────── */
	.chooser {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px;
		margin-bottom: 12px;
		font-size: 13px;
	}
	.clabel {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		color: var(--muted);
	}
	.chooser button {
		min-height: 32px;
		padding: 0 12px;
		border: 1px solid var(--line);
		border-radius: 999px;
		background: var(--surface);
		cursor: pointer;
	}
	.chooser button.on {
		border-color: var(--text);
		background: var(--text);
		color: var(--bg);
		font-weight: 600;
	}
	.hidden-tr {
		margin: -6px 0 12px;
	}
	.runsw {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-height: 32px;
		color: var(--muted);
	}
	.calm {
		padding: 14px 16px;
	}
	.ph {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
	}
	.ph h2 {
		display: flex;
		align-items: center;
		gap: 8px;
		min-width: 0;
		margin: 0;
		font-size: 17px;
	}
	.pname {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.secname {
		font-size: 13px;
		font-weight: 400;
		color: var(--muted);
	}
	.bal {
		display: flex;
		flex-direction: column;
		align-items: flex-end;
		flex: none;
		line-height: 1.15;
	}
	.bal small {
		font-size: 11px;
		color: var(--muted);
	}
	.bal b {
		font-size: 22px;
		font-weight: 800;
		letter-spacing: -0.01em;
	}
	.tiles {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(96px, 1fr));
		gap: 8px;
		margin: 12px 0 4px;
	}
	.tiles div {
		padding: 8px 10px;
		border-radius: 10px;
		background: var(--bg);
	}
	.tiles dt {
		font-size: 11px;
		color: var(--muted);
	}
	.tiles dd {
		margin: 2px 0 0;
		font-size: 15px;
		font-weight: 700;
	}
	.lsec h3 {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto 26px;
		align-items: center;
		gap: 2px;
		margin: 14px 0 2px;
		padding-bottom: 4px;
		border-bottom: 2px solid var(--c);
		font-size: 13px;
		font-weight: 700;
	}
	.lsec .sname {
		padding-inline-start: 6px;
		color: var(--c);
	}
	.lsec .stot {
		padding: 0 9px;
		direction: ltr;
		font-weight: 700;
	}
	.lsec h3 button,
	.addline,
	.adds button {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 4px;
		border: none;
		background: none;
		color: var(--muted);
		cursor: pointer;
	}
	.lsec h3 button {
		width: 26px;
		height: 28px;
		padding: 0;
	}
	.lines {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.after {
		display: flex;
		justify-content: flex-end;
		gap: 8px;
		margin: 2px 0 0;
		padding-inline-end: 35px;
		font-size: 12px;
		color: var(--muted);
	}
	.adds {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		margin-top: 12px;
	}
	.adds button {
		min-height: 30px;
		padding: 0 10px;
		border: 1px dashed var(--line);
		border-radius: 999px;
		font-size: 12px;
	}
	.addline {
		min-height: 34px;
		padding: 0 6px;
		font-size: 13px;
	}
	.flow {
		margin: 10px 0 0;
	}
	.flow li + li {
		border-top: 1px solid var(--line);
	}
	.frow {
		display: grid;
		grid-template-columns: 18px minmax(0, 1fr) auto;
		align-items: center;
		gap: 2px 6px;
		width: 100%;
		padding: 9px 0 8px;
		border: none;
		background: none;
		text-align: start;
		cursor: pointer;
	}
	.chev {
		display: inline-flex;
		color: var(--muted);
		transition: transform 0.15s;
		transform: rotate(-90deg);
	}
	:global([dir='rtl']) .chev {
		transform: rotate(90deg);
	}
	li.on .chev,
	tr.on .chev,
	:global([dir='rtl']) li.on .chev,
	:global([dir='rtl']) tr.on .chev {
		transform: none;
	}
	.fname {
		font-weight: 600;
	}
	.fname small {
		margin-inline-start: 4px;
		font-weight: 400;
		color: var(--muted);
	}
	.ftot {
		direction: ltr;
		font-weight: 700;
	}
	.fbar {
		grid-column: 2 / -1;
		height: 5px;
		border-radius: 3px;
		background: var(--surface-2);
		overflow: hidden;
	}
	.fbar i {
		display: block;
		height: 100%;
		border-radius: 3px;
		background: var(--c);
	}
	.fbar i.plus {
		background: var(--up);
	}
	.fbody {
		padding: 0 0 8px;
	}
	.mx {
		padding: 10px 12px;
	}
	.mx table {
		width: 100%;
		border-collapse: collapse;
		font-size: 14px;
	}
	.mx th,
	.mx td {
		padding: 9px 4px;
		border-bottom: 1px solid var(--line);
		text-align: end;
		font-weight: 400;
	}
	.mx thead th {
		font-size: 13px;
		font-weight: 600;
		white-space: nowrap;
	}
	.mx thead th .dot {
		display: inline-block;
		margin-inline-end: 5px;
	}
	.mx tbody th,
	.mx tfoot th,
	.mx thead th:first-child {
		text-align: start;
	}
	.mx tbody tr {
		cursor: pointer;
	}
	.mx tbody th button {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		padding: 0;
		border: none;
		background: none;
		text-align: start;
		cursor: pointer;
	}
	.mx .fam {
		font-weight: 700;
	}
	.mx tr.on th,
	.mx tr.on td {
		background: var(--bg);
	}
	.mx .inside th,
	.mx .inside td {
		color: var(--muted);
		font-size: 13px;
	}
	.mx tfoot th,
	.mx tfoot td {
		border-bottom: none;
		padding-top: 12px;
		font-size: 16px;
		font-weight: 800;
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
	.covers {
		display: flex;
		align-items: center;
		gap: 4px;
	}
	.settles {
		display: flex;
		align-items: center;
		gap: 8px;
		min-height: 36px;
		font-size: 14px;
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
	/* the cards' bills of the month's statements against the balance's lines: one table, numbers in their columns */
	.bills {
		margin-bottom: 12px;
	}
	.bh {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
	}
	.bh h2 {
		display: flex;
		align-items: center;
		gap: 8px;
		margin: 0;
		font-size: 18px;
	}
	.bh .ok {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		color: var(--up);
		font-size: 14px;
	}
	.btable {
		width: 100%;
		margin-top: 10px;
		border-collapse: collapse;
		font-size: 14px;
	}
	.btable th {
		padding: 4px 6px;
		color: var(--muted);
		font-size: 12px;
		font-weight: 600;
		text-align: start;
	}
	.btable td {
		padding: 7px 6px;
		border-top: 1px solid var(--line);
	}
	.btable .n {
		/* figures keep their right edge in both languages: the decimal points stand under each other */
		text-align: right;
		white-space: nowrap;
		font-variant-numeric: tabular-nums;
	}
	/* the money reads left to right in Hebrew too: its column keeps the end edge */
	.btable td.n :global(.money) {
		direction: ltr;
		unicode-bidi: isolate;
	}
	.btable tfoot td {
		border-top: 2px solid var(--line);
		font-weight: 700;
	}
	.btable tr.off td:last-child {
		color: var(--down);
		font-weight: 600;
	}
	.btable small {
		color: var(--muted);
	}
	.btable .dot {
		display: inline-block;
		width: 8px;
		height: 8px;
		margin-inline-end: 6px;
		border-radius: 50%;
		background: var(--c);
	}
	.btable :global(.okc) {
		color: var(--up);
		vertical-align: middle;
	}
</style>
