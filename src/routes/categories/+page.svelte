<script lang="ts">
	import { onMount, tick } from 'svelte';
	import Plus from '@lucide/svelte/icons/plus';
	import Ellipsis from '@lucide/svelte/icons/ellipsis';
	import ArrowUp from '@lucide/svelte/icons/arrow-up';
	import ArrowDown from '@lucide/svelte/icons/arrow-down';
	import Archive from '@lucide/svelte/icons/archive';
	import Users from '@lucide/svelte/icons/users';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import { foldStore } from '#lib/groups.js';
	import Money from '#lib/Money.svelte';
	import Comment from '#lib/Comment.svelte';
	import { cellKey, comments, loadComments, saveComment } from '#lib/comments.svelte.js';
	import { isShared, settle, sharedPaid, type Split } from '#lib/shared.js';
	import AmountInput from '#lib/AmountInput.svelte';
	import HelpIcon from '#lib/help/HelpIcon.svelte';
	import MonthNav from '#lib/MonthNav.svelte';
	import ViewSwitch from '#lib/ViewSwitch.svelte';
	import { frameBalance, personFrame, type Category, type Cell, type FrameBalance, type PersonFrame } from '#lib/frame.js';
	import { fmt } from '#lib/money.js';
	import { colorOf } from '#lib/palette.js';
	import { i18n, monthName, t } from '#lib/i18n.svelte.js';
	import { api, ui } from '#lib/ui.svelte.js';

	/**
	 * Stage 2 — the month's frame: each person's categories with a plan and a fact, typed as sums; what is left of
	 * every category; the frame held against the month's income, and the fact — against what the balance says is
	 * charged. One person, the other, or both with the family's total.
	 */
	interface Person {
		id: number;
		name: string;
		color: string;
	}
	interface Data {
		month: string;
		people: Person[];
		categories: Category[];
		cells: Cell[];
		money: { personId: number; income: number; received: number; charged: number; settled: number; future: number }[];
		source: string | null;
		split: Split;
	}
	let data = $state<Data | null>(null);
	let problem = $state<string | null>(null);
	let more = $state<Category | null>(null);
	/** only the categories that carry a number this month: the long tree folds to what matters */
	let onlyUsed = $state(false);
	onMount(() => {
		try {
			onlyUsed = localStorage.getItem('finances-only-used') === '1';
		} catch {
			/* ignore */
		}
	});
	// 2.12.2026: the long tree folds by group, and a row of the groups' names at the top leads straight to one
	const folds = foldStore('categories');
	let closed = $state<string[]>([]);
	onMount(() => (closed = folds.read()));
	const shut = (id: number) => closed.includes(String(id));
	function fold(id: number, to?: boolean) {
		const k = String(id);
		const close = to ?? !closed.includes(k);
		closed = close ? [...new Set([...closed, k])] : closed.filter((x) => x !== k);
		folds.write(closed);
	}
	async function jump(id: number) {
		fold(id, false);
		await tick();
		document.querySelector(`[data-grp="${id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
	}
	function toggleUsed() {
		onlyUsed = !onlyUsed;
		try {
			localStorage.setItem('finances-only-used', onlyUsed ? '1' : '0');
		} catch {
			/* ignore */
		}
	}

	const frames = $derived(data ? data.people.map((p) => personFrame(p.id, data!.categories, data!.cells)) : []);
	const shown = $derived(ui.view === 'all' ? frames : frames.filter((f) => f.personId === ui.view));
	const moneyOf = (id: number) => data?.money.find((m) => m.personId === id) ?? { income: 0, received: 0, charged: 0, settled: 0, future: 0 };
	const balanceOf = (f: PersonFrame) => frameBalance(f, moneyOf(f.personId).income, moneyOf(f.personId).charged);
	const family = $derived(
		frameBalance(
			{ plan: frames.reduce((s, f) => s + f.plan, 0), fact: frames.reduce((s, f) => s + f.fact, 0) },
			// what one passed to the other is not the family's income
			(data?.money ?? []).reduce((s, m) => s + m.income - m.received, 0),
			(data?.money ?? []).reduce((s, m) => s + m.charged, 0)
		)
	);
	const person = (id: number) => data?.people.find((p) => p.id === id);
	// the tree is one for both: the row of groups shows each once and leads to the first block on the screen
	const jumpGroups = $derived((shown[0]?.groups ?? []).filter((g) => g.group).map((g) => ({ id: g.group!.id, name: g.group!.name })));
	/** the fact of every group for each of the two and together: the tree is one, so the groups line up */
	const familyGroups = $derived.by(() => {
		const out = new Map<string, { key: string; id: number | null; name: string; facts: number[]; total: number }>();
		frames.forEach((f, i) => {
			for (const g of f.groups) {
				const key = g.group ? `g${g.group.id}` : 'loose';
				const row = out.get(key) ?? { key, id: g.group?.id ?? null, name: g.group?.name ?? t('cat.nogroup'), facts: frames.map(() => 0), total: 0 };
				row.facts[i] += g.fact;
				row.total += g.fact;
				out.set(key, row);
			}
		});
		return [...out.values()].filter((r) => r.total);
	});
	let mergeInto = $state<number | ''>('');
	async function merge() {
		if (!more || mergeInto === '') return;
		if (await act({ action: 'merge', id: more.id, into: mergeInto })) ((more = null), (mergeInto = ''));
	}
	function foldAll() {
		const all = jumpGroups.map((g) => String(g.id));
		closed = all.every((k) => closed.includes(k)) ? closed.filter((k) => !all.includes(k)) : [...new Set([...closed, ...all])];
		folds.write(closed);
	}
	const tint = (p: Person | undefined) => (p ? colorOf(p.color)[ui.dark ? 'dark' : 'light'] : 'var(--muted)');
	const sign = (v: number) => (v > 0 ? 'up' : v < 0 ? 'down' : '');
	const hasPlan = (f: PersonFrame) => f.groups.some((g) => g.rows.some((r) => r.cell?.plan != null));

	// ── stage 5: the family's shared expenses and the month's settlement between the two ──
	const shared = (c: Category) => isShared(c, data?.categories ?? []);
	/** shared only because its group is: the mark is the group's to change */
	const byGroup = (c: Category) => !c.isGroup && !c.shared && shared(c);
	const anyShared = $derived((data?.categories ?? []).some((c) => c.shared && !c.archived));
	const settlement = $derived.by(() => {
		if (!data || data.people.length !== 2) return null;
		const side = (id: number) => ({ personId: id, paid: sharedPaid(id, data!.categories, data!.cells), income: moneyOf(id).income - moneyOf(id).received, passed: moneyOf(id).settled });
		const [a, b] = data.people;
		return { ...settle(side(a.id), side(b.id), data.split), paid: [side(a.id).paid, side(b.id).paid] };
	});
	let customPct = $state('');
	let recorded = $state(false);
	async function setSplit(split: Split) {
		await act({ action: 'split', split });
	}
	async function record() {
		const st = settlement;
		if (!st?.debtor || st.rest <= 0) return;
		try {
			await api('/api/lines', { action: 'add', month: ui.month, personId: st.debtor, section: 'other', label: t('shared.label'), expr: String(st.rest / 100), transferTo: st.creditor, settles: true });
			recorded = true;
			await load();
		} catch (e) {
			problem = (e as Error).message;
		}
	}

	async function load(m = ui.month) {
		try {
			data = await api(`/api/frame?m=${m}`);
			if (m !== ui.month) recorded = false;
			ui.month = m;
			problem = null;
		} catch (e) {
			problem = (e as Error).message;
		}
	}
	onMount(() => {
		load();
		loadComments();
	});

	/** an action that answers with the whole frame again */
	async function act(body: Record<string, unknown>) {
		try {
			data = await api('/api/frame', { month: ui.month, ...body });
			problem = null;
			return true;
		} catch (e) {
			problem = (e as Error).message;
			return false;
		}
	}
	async function setCell(personId: number, categoryId: number, patch: { planExpr?: string; factExpr?: string }): Promise<string | null> {
		try {
			const { cell } = await api('/api/frame', { action: 'cell', month: ui.month, personId, categoryId, ...patch });
			if (data) data.cells = [...data.cells.filter((c) => c.categoryId !== categoryId || c.personId !== personId), ...(cell ? [cell] : [])];
			return null;
		} catch (e) {
			return (e as Error).message;
		}
	}
	async function addCategory(personId: number, parentId: number | null, isGroup = false) {
		const before = new Set(data?.categories.map((c) => c.id));
		if (!(await act({ action: 'category', parentId, isGroup, name: t(isGroup ? 'cat.newGroup' : 'cat.new') }))) return;
		const made = data?.categories.find((c) => !before.has(c.id));
		await tick();
		// the tree is one for both: the new row is opened in the block it was added from
		const el = made && document.querySelector<HTMLInputElement>(`[data-person="${personId}"] input[data-cat="${made.id}"]`);
		el?.focus();
		el?.select();
	}
	const rename = (c: Category, name: string) => (name.trim() && name.trim() !== c.name ? act({ action: 'category', id: c.id, name }) : load());
	async function change(patch: Record<string, unknown>) {
		if (!more) return;
		const id = more.id;
		if (await act({ action: 'category', id, ...patch })) more = patch.archived ? null : (data?.categories.find((c) => c.id === id) ?? null);
	}
</script>

{#snippet money(b: FrameBalance, withIncome: boolean, future = 0)}
	<dl class="sum">
		<div><dt>{t('frame.income')}</dt><dd class="num">{fmt(b.income, i18n.locale)}</dd></div>
		<div><dt>{t('frame.plan')}</dt><dd class="num">{fmt(b.plan, i18n.locale)}</dd></div>
		<div>
			<dt>{b.free < 0 ? t('frame.over') : t('frame.free')}</dt>
			<dd class="num {sign(b.free)}">{fmt(b.free, i18n.locale, { sign: true })}</dd>
		</div>
		<div class="sep"><dt>{t('frame.fact')}</dt><dd class="num">{fmt(b.fact, i18n.locale)}</dd></div>
		<div><dt>{t('frame.left')}</dt><dd class="num {sign(b.left)}">{fmt(b.left, i18n.locale, { sign: true })}</dd></div>
	</dl>
	{#if b.charged}
		<p class="note">
			{t('frame.charged')}: <span class="num">{fmt(b.charged, i18n.locale)}</span>{#if b.unsorted}
				{' — '}<span class="num">{fmt(Math.abs(b.unsorted), i18n.locale)}</span> {b.unsorted > 0 ? t('frame.unsorted') : t('frame.oversorted')}{/if}
			<HelpIcon topic="frame.charged" size={15} />
		</p>
	{:else if withIncome && !b.income}
		<p class="note">{t('frame.noIncome')}</p>
	{/if}
	{#if future}<p class="note"><a href="/future">{t('frame.future')}</a>: <span class="num">{fmt(future, i18n.locale)}</span></p>{/if}
{/snippet}

{#snippet block(f: PersonFrame)}
	{@const p = person(f.personId)}
	{@const mine = data?.categories ?? []}
	<section class="person" data-person={f.personId} style:--c={tint(p)} aria-label={p?.name}>
		<header>
			<h2><span class="dot"></span>{p?.name} <HelpIcon topic="frame.income" /></h2>
		</header>
		{@render money(balanceOf(f), true, moneyOf(f.personId).future)}

		{#if !mine.length}
			<p class="note">{t('frame.empty')}</p>
			<div class="adds">
				<button class="primary" onclick={() => act({ action: 'seed', lang: i18n.lang })}>{t('frame.starter')}</button>
				<button onclick={() => addCategory(f.personId, null, true)}><Plus size={16} /> {t('cat.addGroup')}</button>
				<button onclick={() => addCategory(f.personId, null)}><Plus size={16} /> {t('cat.add')}</button>
			</div>
		{:else}
			{#if !hasPlan(f) && data?.source}
				<p class="note banner">{t('frame.noplan')} <button onclick={() => act({ action: 'copyPlan', personId: f.personId })}>{t('frame.copy')} {monthName(data.source)}</button></p>
			{/if}
			<div class="grid head">
				<span>{t('frame.cat')} <HelpIcon topic="frame.plan" size={15} /></span><span class="r">{t('frame.plan')}</span><span class="r">{t('frame.fact')}</span><span class="r left">{t('frame.left')}</span><span class="r run">{t('frame.running')}</span><span></span>
			</div>
			{#each f.groups as g (g.group?.id ?? `loose-${g.rows[0]?.cat.id}`)}
				<div class="group" data-grp={g.group?.id} class:shut={!!g.group && shut(g.group.id)}>
					{#if g.group}
						{@const gr = g.group}
						<div class="grid ghead">
							<span class="ncell">
								<button class="icon chev" aria-expanded={!shut(gr.id)} aria-label={gr.name} onclick={() => fold(gr.id)}><ChevronDown size={16} /></button>
								<input class="name" data-cat={gr.id} value={gr.name} maxlength="80" aria-label={t('cat.group')} onchange={(e) => rename(gr, e.currentTarget.value)} />
								{#if gr.shared}<span class="sh" title={t('cat.shared')}><Users size={13} /></span>{/if}
							</span>
							<span class="r num">{fmt(g.plan, i18n.locale)}</span>
							<span class="r num">{fmt(g.fact, i18n.locale)}</span>
							<span class="r num left {sign(g.plan - g.fact)}">{g.plan || g.fact ? fmt(g.plan - g.fact, i18n.locale, { sign: true }) : ''}</span>
							<span class="gtools">
								<button class="icon gadd" aria-label="{t('cat.add')}: {gr.name}" onclick={() => addCategory(f.personId, gr.id)}><Plus size={16} /></button>
								<button class="icon" aria-label="{t('cat.more')}: {gr.name}" onclick={() => (more = gr)}><Ellipsis size={16} /></button>
							</span>
						</div>
					{/if}
					{#each g.rows.filter((r) => (!g.group || !shut(g.group.id)) && (!onlyUsed || r.plan || r.fact || r.cell)) as r (r.cat.id)}
						{@const kp = cellKey(r.cat.id, f.personId, ui.month, 'plan')}
						{@const kf = cellKey(r.cat.id, f.personId, ui.month, 'fact')}
						<div class="grid row" class:archived={r.cat.archived}>
							<span class="ncell">
								<input class="name" data-cat={r.cat.id} value={r.cat.name} maxlength="80" aria-label={t('frame.cat')} onchange={(e) => rename(r.cat, e.currentTarget.value)} />
								{#if shared(r.cat)}<span class="sh" title={t('cat.shared')}><Users size={13} /></span>{/if}
							</span>
							<Comment text={comments.map[kp]} onSave={(x) => saveComment(kp, x)}><AmountInput quiet col="plan-{f.personId}" label="{t('frame.plan')}: {r.cat.name}" value={r.cell?.plan ?? null} expr={r.cell?.planExpr ?? null} onCommit={(x) => setCell(f.personId, r.cat.id, { planExpr: x })} /></Comment>
							<Comment text={comments.map[kf]} onSave={(x) => saveComment(kf, x)}><AmountInput col="fact-{f.personId}" label="{t('frame.fact')}: {r.cat.name}" value={r.cell?.fact ?? null} expr={r.cell?.factExpr ?? null} onCommit={(x) => setCell(f.personId, r.cat.id, { factExpr: x })} /></Comment>
							<span class="r num left {sign(r.left)}">{r.plan || r.fact ? fmt(r.left, i18n.locale, { sign: true }) : ''}</span>
							<span class="r num run">{r.fact ? fmt(r.runningFact, i18n.locale) : ''}</span>
							<button class="icon" aria-label="{t('cat.more')}: {r.cat.name}" onclick={() => (more = r.cat)}><Ellipsis size={16} /></button>
						</div>
					{/each}
				</div>
			{/each}
			<div class="grid total">
				<span>{t('frame.total')}</span>
				<span class="r num">{fmt(f.plan, i18n.locale)}</span>
				<span class="r num">{fmt(f.fact, i18n.locale)}</span>
				<span class="r num left {sign(f.plan - f.fact)}">{fmt(f.plan - f.fact, i18n.locale, { sign: true })}</span>
				<span class="run"></span><span></span>
			</div>
			<div class="adds">
				<button onclick={() => addCategory(f.personId, null, true)}><Plus size={16} /> {t('cat.addGroup')}</button>
				<button onclick={() => addCategory(f.personId, null)}><Plus size={16} /> {t('cat.add')}</button>
				<HelpIcon topic="categories.manage" />
			</div>
		{/if}
	</section>
{/snippet}

<div class="head">
	<div>
		<h1>{t('frame.title')} <HelpIcon topic="frame.screen" /></h1>
		<p class="remind">{t('frame.remind')}</p>
	</div>
	<MonthNav month={ui.month} onGo={load} />
</div>

{#if problem}<p class="error" role="alert">{problem}</p>{/if}

{#if data}
	<ViewSwitch people={data.people} />
	{#if data.categories.length}
		<div class="toolsrow">
			<label class="used"><input type="checkbox" checked={onlyUsed} onchange={toggleUsed} /> {t('frame.onlyUsed')}</label>
			{#if jumpGroups.length}<button class="foldall" onclick={foldAll}>{jumpGroups.every((g) => closed.includes(String(g.id))) ? t('fold.open') : t('fold.close')}</button>{/if}
		</div>
		{#if jumpGroups.length > 1}
			<nav class="jump" aria-label={t('frame.jump')}>
				<HelpIcon topic="frame.jump" size={16} />
				{#each jumpGroups as g (g.id)}
					<button onclick={() => jump(g.id)}>{g.name}</button>
				{/each}
			</nav>
		{/if}
	{/if}
	{#if ui.view === 'all'}
		<section class="card">
			<h2>{t('frame.family')}</h2>
			{@render money(family, false, (data?.money ?? []).reduce((s, m) => s + m.future, 0))}
		</section>
	{/if}
	{#if ui.view === 'all' && settlement && data.categories.length}
		{@const st = settlement}
		{@const [a, b] = data.people}
		<section class="card">
			<h2><Users size={18} /> {t('shared.title')} <HelpIcon topic="shared.settle" /></h2>
			{#if !anyShared}
				<p class="note">{t('shared.hint')}</p>
			{:else}
				<dl class="sum">
					<div><dt>{t('shared.total')}</dt><dd class="num">{fmt(st.total, i18n.locale)}</dd></div>
					{#each [a, b] as p, i (p.id)}
						<div class="sep"><dt><span class="dot" style:--c={tint(p)}></span> {p.name}: {t('shared.paid')}</dt><dd class="num">{fmt(st.paid[i], i18n.locale)} <small>· {t('shared.share')} {fmt(st.shares[i], i18n.locale)}</small></dd></div>
					{/each}
				</dl>
				<div class="splitrow">
					<div class="seg small" role="radiogroup" aria-label={t('shared.share')}>
						<button role="radio" aria-checked={data.split.mode === 'half'} class:on={data.split.mode === 'half'} onclick={() => setSplit({ mode: 'half' })}>{t('split.half')}</button>
						<button role="radio" aria-checked={data.split.mode === 'income'} class:on={data.split.mode === 'income'} onclick={() => setSplit({ mode: 'income' })}>{t('split.income')}</button>
						<button role="radio" aria-checked={data.split.mode === 'custom'} class:on={data.split.mode === 'custom'} onclick={() => ((customPct = String(st.pct)), setSplit({ mode: 'custom', pct: st.pct }))}>{t('split.custom')}</button>
					</div>
					{#if data.split.mode === 'custom'}
						<label class="pct">{a.name} <input class="num" inputmode="decimal" value={customPct || String(st.pct)} onchange={(e) => setSplit({ mode: 'custom', pct: Number(e.currentTarget.value.replace(',', '.')) })} /> %</label>
					{:else}
						<span class="note">{a.name} {st.pct}% · {b.name} {Math.round((100 - st.pct) * 10) / 10}%</span>
					{/if}
				</div>
				{#if !st.debtor}
					<p class="verdict">{t('shared.even')}</p>
				{:else}
					<p class="verdict">{t('shared.owes')}: <b>{person(st.debtor)?.name}</b> <span class="arrow">→</span> <b>{person(st.creditor!)?.name}</b> <b class="num">{fmt(st.owes, i18n.locale)}</b></p>
					{#if st.passed}<p class="note">{t('shared.passed')}: <span class="num">{fmt(st.passed, i18n.locale)}</span></p>{/if}
					{#if st.rest > 0}
						<p class="note">{t('shared.rest')}: <b class="num">{fmt(st.rest, i18n.locale)}</b></p>
						{#if recorded}<p class="note ok">{t('shared.recorded')}</p>{:else}<button class="pill" onclick={record}>{t('shared.record')}</button>{/if}
					{:else if st.rest < 0}
						<p class="note">{t('shared.back')} <span class="num">{fmt(-st.rest, i18n.locale)}</span></p>
					{/if}
				{/if}
			{/if}
		</section>
	{/if}
	{#if ui.view === 'all' && frames.length > 1 && familyGroups.length}
		<section class="card fam">
			<h2>{t('frame.byGroup')} <HelpIcon topic="frame.family" /></h2>
			<table>
				<thead>
					<tr><th></th>{#each data.people as p (p.id)}<th style:--c={tint(p)}><span class="dot"></span> {p.name}</th>{/each}<th>{t('frame.total')}</th></tr>
				</thead>
				<tbody>
					{#each familyGroups as g (g.key)}
						<tr><th>{#if g.id}<button class="lnk" onclick={() => jump(g.id!)}>{g.name}</button>{:else}{g.name}{/if}</th>{#each g.facts as x, i (i)}<td><Money value={x || null} cents="none" /></td>{/each}<td class="tot"><Money value={g.total || null} cents="none" /></td></tr>
					{/each}
				</tbody>
				<tfoot>
					<tr><th>{t('frame.total')}</th>{#each frames as f (f.personId)}<td><Money value={f.fact} cents="none" /></td>{/each}<td class="tot"><Money value={frames.reduce((n, f) => n + f.fact, 0)} cents="none" /></td></tr>
				</tfoot>
			</table>
		</section>
	{/if}
	<div class="blocks" class:two={shown.length > 1}>
		{#each shown as f (f.personId)}{@render block(f)}{/each}
	</div>
{/if}

{#if more}
	{@const c = more}
	{@const groups = (data?.categories ?? []).filter((g) => g.isGroup && !g.archived)}
	{@const twins = (data?.categories ?? []).filter((x) => x.isGroup === c.isGroup && x.id !== c.id && !x.archived)}
	<div class="backdrop" role="presentation" onclick={() => (more = null)}></div>
	<div class="sheet" role="dialog" aria-label={c.name}>
		<header><b>{c.name}</b><button class="link" onclick={() => (more = null)}>{t('done')}</button></header>
		{#if !c.isGroup}
			<label class="lbl" for="cgroup">{t('cat.group')}</label>
			<select id="cgroup" value={c.parentId ?? ''} onchange={(e) => change({ parentId: e.currentTarget.value ? Number(e.currentTarget.value) : null })}>
				<option value="">{t('cat.nogroup')}</option>
				{#each groups as g (g.id)}<option value={g.id}>{g.name}</option>{/each}
			</select>
		{/if}
		<label class="check"><input type="checkbox" checked={shared(c)} disabled={byGroup(c)} onchange={(e) => change({ shared: e.currentTarget.checked })} /> {byGroup(c) ? t('cat.shared.byGroup') : t('cat.shared')}</label>
		{#if twins.length}
			<label class="lbl" for="cmerge">{t('cat.merge')} <HelpIcon topic="categories.merge" size={15} /></label>
			<div class="mergerow">
				<select id="cmerge" bind:value={mergeInto}>
					<option value="">{t('cat.merge.pick')}</option>
					{#each twins as x (x.id)}<option value={x.id}>{x.parentId ? `${groups.find((g) => g.id === x.parentId)?.name ?? ''} › ` : ''}{x.name}</option>{/each}
				</select>
				<button class="pill" disabled={mergeInto === ''} onclick={merge}>{t('cat.merge.go')}</button>
			</div>
			{#if mergeInto !== ''}<p class="note">{t('cat.merge.hint')}</p>{/if}
		{/if}
		<div class="seg">
			<button onclick={() => change({ move: 'up' })}><ArrowUp size={16} /> {t('cat.up')}</button>
			<button onclick={() => change({ move: 'down' })}><ArrowDown size={16} /> {t('cat.down')}</button>
		</div>
		<button class="quiet" onclick={() => change({ archived: true })}><Archive size={16} /> {t('cat.archive')}</button>
		<p class="note">{t('cat.archive.hint')}</p>
	</div>
{/if}

<style>
	.fam table {
		width: 100%;
		border-collapse: collapse;
		font-size: 14px;
	}
	.fam th,
	.fam td {
		padding: 7px 4px;
		border-bottom: 1px solid var(--line);
		text-align: end;
		font-weight: 400;
	}
	.fam thead th {
		font-size: 13px;
		font-weight: 600;
		white-space: nowrap;
	}
	.fam tbody th,
	.fam tfoot th {
		text-align: start;
	}
	.fam .tot,
	.fam tfoot td,
	.fam tfoot th {
		font-weight: 700;
	}
	.fam tfoot td,
	.fam tfoot th {
		border-bottom: none;
	}
	.lnk {
		padding: 0;
		border: none;
		background: none;
		color: inherit;
		font: inherit;
		text-align: start;
		text-decoration: underline;
		text-decoration-color: var(--line);
		cursor: pointer;
	}
	.mergerow {
		display: flex;
		gap: 8px;
	}
	.mergerow select {
		flex: 1;
		min-width: 0;
	}
	.toolsrow {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
	}
	.foldall {
		min-height: 32px;
		padding: 0 4px;
		border: none;
		background: none;
		color: var(--muted);
		font-size: 13px;
		text-decoration: underline;
		cursor: pointer;
	}
	/* the groups' names in one row that stays at the top: a tap leads to the group and opens it */
	.jump {
		position: sticky;
		top: 0;
		z-index: 5;
		display: flex;
		align-items: center;
		gap: 6px;
		margin: 0 -12px 12px;
		padding: 8px 12px;
		overflow-x: auto;
		background: var(--bg);
		scrollbar-width: none;
	}
	.jump button {
		flex: none;
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-height: 32px;
		padding: 0 12px;
		border: 1px solid var(--line);
		border-radius: 999px;
		background: var(--surface);
		font-size: 13px;
		white-space: nowrap;
		cursor: pointer;
	}
	.group {
		scroll-margin-top: 56px;
	}
	.chev {
		transition: transform 0.15s;
	}
	.shut .chev {
		transform: rotate(-90deg);
	}
	:global([dir='rtl']) .shut .chev {
		transform: rotate(90deg);
	}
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
	.card,
	.person {
		padding: 12px 14px;
		border-radius: var(--r);
		background: var(--surface);
	}
	.card {
		margin-bottom: 12px;
	}
	h2 {
		margin: 0;
		font-size: 18px;
	}
	.blocks {
		display: grid;
		gap: 12px;
	}
	/* a block alone keeps the width it has beside another one: stretched over the whole screen, a category's name and
	   its numbers stand too far apart to be read as one row (owner 2.12.2026) */
	.blocks:not(.two) {
		max-width: 600px;
	}
	.fam {
		max-width: 600px;
		box-sizing: border-box;
	}
	@media (min-width: 1000px) {
		.blocks.two {
			grid-template-columns: 1fr 1fr;
			align-items: start;
		}
	}
	.person {
		border-inline-start: 4px solid var(--c);
	}
	.person h2 {
		display: flex;
		align-items: center;
		gap: 8px;
	}
	.dot {
		flex: none;
		width: 10px;
		height: 10px;
		border-radius: 50%;
		background: var(--c);
	}
	.sum {
		display: flex;
		flex-wrap: wrap;
		gap: 6px 18px;
		margin: 8px 0 0;
	}
	.sum div {
		display: flex;
		flex-direction: column;
	}
	.sum .sep {
		padding-inline-start: 18px;
		border-inline-start: 1px solid var(--line);
	}
	.sum dt {
		font-size: 12px;
		color: var(--muted);
	}
	.sum dd {
		margin: 0;
		font-weight: 700;
	}
	.note {
		margin: 8px 0 0;
		font-size: 13px;
		color: var(--muted);
	}
	.card h2 {
		display: flex;
		align-items: center;
		gap: 8px;
	}
	.sum small {
		font-weight: 400;
		color: var(--muted);
	}
	.splitrow {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px 12px;
		margin-top: 10px;
	}
	.seg.small {
		display: inline-grid;
	}
	.seg.small button {
		min-height: 34px;
		padding: 0 12px;
		font-size: 14px;
	}
	.seg.small button.on {
		background: var(--surface);
		font-weight: 700;
	}
	.pct {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		font-size: 14px;
	}
	.pct input {
		width: 4.5em;
		min-height: 34px;
		padding: 0 8px;
		border: 1px solid var(--line);
		border-radius: 8px;
		background: var(--bg);
		text-align: right;
	}
	.verdict {
		margin: 12px 0 0;
		font-size: 17px;
	}
	:global([dir='rtl']) .arrow {
		display: inline-block;
		transform: scaleX(-1);
	}
	.pill {
		margin-top: 8px;
		min-height: 38px;
		padding: 0 14px;
		border: 1px solid var(--line);
		border-radius: 999px;
		background: none;
		cursor: pointer;
	}
	.note.ok {
		color: var(--up);
		font-weight: 600;
	}
	.check {
		display: flex;
		align-items: center;
		gap: 8px;
		min-height: 40px;
	}
	.note a {
		color: inherit;
	}
	.banner button {
		border: none;
		background: none;
		padding: 0;
		color: var(--text);
		font-weight: 700;
		text-decoration: underline;
		cursor: pointer;
	}
	/* one grid for the head, the groups and the rows, so the columns stand under each other */
	.grid {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 5.6em 6em 5.4em 5.6em 28px;
		align-items: center;
		gap: 2px 4px;
	}
	.r {
		text-align: right;
		padding-inline: 6px;
	}
	.head.grid {
		margin: 14px 0 2px;
		font-size: 11px;
		font-weight: 700;
		letter-spacing: 0.04em;
		text-transform: uppercase;
		color: var(--muted);
	}
	.head.grid span:first-child {
		padding-inline-start: 8px;
	}
	.group {
		padding: 4px 0;
		border-top: 1px solid var(--line);
	}
	.ghead {
		font-weight: 700;
		color: var(--c);
	}
	.ghead .num {
		font-size: 13px;
	}
	.ncell {
		display: flex;
		align-items: center;
		min-width: 0;
	}
	/* the family's expense: a small sign by the name */
	.sh {
		flex: none;
		display: inline-flex;
		padding-inline: 2px 6px;
		color: var(--muted);
	}
	.name {
		box-sizing: border-box;
		width: 100%;
		min-width: 0;
		min-height: 34px;
		padding: 0 8px;
		border: 1px solid transparent;
		border-radius: 8px;
		background: none;
		text-overflow: ellipsis;
	}
	.ghead .name {
		font-weight: 700;
		color: var(--c);
		text-transform: uppercase;
		font-size: 13px;
		letter-spacing: 0.03em;
	}
	.row .name {
		padding-inline-start: 16px;
	}
	.name:hover {
		border-color: var(--line);
	}
	.name:focus {
		outline: none;
		border-color: var(--text);
		background: var(--bg);
		color: var(--text);
	}
	.left {
		font-size: 13px;
		font-weight: 600;
	}
	.run {
		font-size: 12px;
		color: var(--muted);
	}
	.archived .name {
		text-decoration: line-through;
		color: var(--muted);
	}
	.icon {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 28px;
		height: 30px;
		padding: 0;
		border: none;
		border-radius: 8px;
		background: none;
		color: var(--muted);
		cursor: pointer;
	}
	.gtools {
		grid-column: 5 / 7;
		display: flex;
		justify-content: flex-end;
		gap: 2px;
	}
	.icon.gadd {
		background: var(--surface-2);
		color: var(--text);
	}
	.total {
		padding: 8px 0 2px;
		border-top: 2px solid var(--line);
		font-weight: 800;
	}
	.total span:first-child {
		padding-inline-start: 8px;
	}
	.adds {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		margin-top: 10px;
	}
	.adds button {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		min-height: 36px;
		padding: 0 12px;
		border: 1px solid var(--line);
		border-radius: 999px;
		background: none;
		font-size: 14px;
		cursor: pointer;
	}
	.adds .primary {
		border: none;
		background: var(--accent);
		color: var(--accent-text);
		font-weight: 700;
	}
	/*
	 * The block's own width decides, not the screen's: two blocks side by side on a computer are each narrow.
	 * Narrow — the running column goes; a phone — the name takes a line of its own, the numbers stand under it.
	 */
	.person {
		container-type: inline-size;
	}
	@container (max-width: 700px) {
		.grid {
			grid-template-columns: minmax(0, 1fr) 5.4em 6em 5.6em 58px;
		}
		.run {
			display: none !important;
		}
		.gtools {
			grid-column: 5;
		}
		.row > .icon {
			justify-self: end;
		}
	}
	@container (max-width: 470px) {
		.grid {
			grid-template-columns: 1fr 1fr 1fr 28px;
		}
		.head.grid span:first-child {
			display: none;
		}
		.row,
		.ghead,
		.total {
			padding-bottom: 4px;
		}
		.row > .ncell,
		.total > span:first-child {
			grid-column: 1 / 4;
			grid-row: 1;
		}
		.ghead > .ncell {
			grid-column: 1 / 3;
			grid-row: 1;
		}
		.ghead > .gtools {
			grid-column: 3 / 5;
			grid-row: 1;
		}
		.row > .icon {
			grid-column: 4;
			grid-row: 1;
		}
		.row > :global(input:nth-child(2)),
		.ghead > :nth-child(2),
		.total > :nth-child(2) {
			grid-column: 1;
			grid-row: 2;
		}
		.row > :global(input:nth-child(3)),
		.ghead > :nth-child(3),
		.total > :nth-child(3) {
			grid-column: 2;
			grid-row: 2;
		}
		.row > .left,
		.ghead > .left,
		.total > .left {
			grid-column: 3;
			grid-row: 2;
		}
		.row .name {
			padding-inline-start: 8px;
			font-weight: 600;
		}
	}
	.used {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		margin: 0 0 10px;
		font-size: 13px;
		color: var(--muted);
	}
	.error {
		padding: 8px 12px;
		border-radius: 10px;
		background: var(--surface);
		color: var(--down);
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
	.link,
	.quiet {
		border: none;
		background: none;
		cursor: pointer;
	}
	.link {
		font-weight: 600;
	}
	.quiet {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 6px;
		min-height: 44px;
		color: var(--muted);
	}
	.lbl {
		font-size: 13px;
		color: var(--muted);
	}
	select {
		min-height: 42px;
		padding: 0 10px;
		border: 1px solid var(--line);
		border-radius: 10px;
		background: var(--bg);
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
	.seg button {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 6px;
		min-height: 40px;
		border: none;
		border-radius: 8px;
		background: none;
		cursor: pointer;
	}
</style>
