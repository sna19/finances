<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { page } from '$app/state';
	import { replaceState } from '$app/navigation';
	import Plus from '@lucide/svelte/icons/plus';
	import ChevronLeft from '@lucide/svelte/icons/chevron-left';
	import X from '@lucide/svelte/icons/x';
	import PiggyBank from '@lucide/svelte/icons/piggy-bank';
	import AmountInput from '#lib/AmountInput.svelte';
	import Comment from '#lib/Comment.svelte';
	import { comments, loadComments, saveComment } from '#lib/comments.svelte.js';
	import HelpIcon from '#lib/help/HelpIcon.svelte';
	import ViewSwitch from '#lib/ViewSwitch.svelte';
	import { tripSummary, type Article, type Fact, type Trip } from '#lib/trips.js';
	import { fmt, thisMonth } from '#lib/money.js';
	import { colorOf } from '#lib/palette.js';
	import { i18n, monthName, t } from '#lib/i18n.svelte.js';
	import { api, ui } from '#lib/ui.svelte.js';

	/**
	 * Stage 7 — trips: each is a small budget of its own. Articles with a plan, what each of the two paid in shekels
	 * and in the trip's currency (brought to shekels at the trip's rate), what is left; saving for it is a future
	 * expense made from the trip in one tap.
	 */
	interface Person {
		id: number;
		name: string;
		color: string;
	}
	type Listed = Trip & { plan: number; fact: number; paid: Record<number, number> };
	interface Detail {
		people: Person[];
		trip: Trip;
		articles: Article[];
		facts: Fact[];
		goal: { id: number; name: string; amount: number; saved: number; doneAt: string | null } | null;
	}
	let list = $state<{ people: Person[]; trips: Listed[] } | null>(null);
	let detail = $state<Detail | null>(null);
	let problem = $state<string | null>(null);
	let form = $state<{ name: string; month: string; currency: string; rate: string } | null>(null);
	let saver = $state(false);

	const people = $derived(detail?.people ?? list?.people ?? []);
	const sum = $derived(detail ? tripSummary(detail.trip, detail.articles, detail.facts, detail.people.map((p) => p.id)) : null);
	const who = $derived(ui.view === 'all' ? null : (people.find((p) => p.id === ui.view) ?? null));
	const tint = (p: Person | undefined) => (p ? colorOf(p.color)[ui.dark ? 'dark' : 'light'] : 'var(--muted)');
	const sign = (v: number) => (v > 0 ? 'up' : v < 0 ? 'down' : '');
	const factOf = (articleId: number, personId: number) => detail?.facts.find((f) => f.articleId === articleId && f.personId === personId);

	async function call<T>(fn: () => Promise<T>): Promise<T | null> {
		try {
			const r = await fn();
			problem = null;
			return r;
		} catch (e) {
			problem = (e as Error).message;
			return null;
		}
	}
	async function loadList() {
		detail = null;
		replaceState('/trips', {});
		list = (await call(() => api('/api/trips'))) ?? list;
	}
	async function open(id: number) {
		const d = await call(() => api(`/api/trips?id=${id}`));
		if (d) {
			detail = d;
			replaceState(`/trips?id=${id}`, {});
		}
	}
	onMount(() => {
		loadComments();
		const id = Number(page.url.searchParams.get('id'));
		if (id)
			open(id).then(() => {
				if (!detail) loadList();
			});
		else loadList();
	});

	async function act(body: Record<string, unknown>): Promise<string | null> {
		try {
			detail = await api('/api/trips', { tripId: detail?.trip.id, ...body });
			return null;
		} catch (e) {
			return (e as Error).message;
		}
	}
	const tell = async (body: Record<string, unknown>) => (problem = await act(body));
	async function create() {
		if (!form) return;
		const d = await call(() => api('/api/trips', { action: 'trip', ...form, lang: i18n.lang }));
		if (d) {
			detail = d as Detail;
			form = null;
			replaceState(`/trips?id=${detail.trip.id}`, {});
		}
	}
	async function addArticle() {
		const before = new Set(detail?.articles.map((a) => a.id));
		await tell({ action: 'article', name: t('trip.newArticle') });
		const made = detail?.articles.find((a) => !before.has(a.id));
		await tick();
		const el = made && document.querySelector<HTMLInputElement>(`input[data-art="${made.id}"]`);
		el?.focus();
		el?.select();
	}
	async function remove() {
		if (!detail || !confirm(t('trip.delete.sure'))) return;
		const r = await call(() => api('/api/trips', { action: 'delete', id: detail!.trip.id }));
		if (r) {
			list = r as typeof list;
			detail = null;
			replaceState('/trips', {});
		}
	}
	/** saving for the trip is a one-off future expense: its plan by its month */
	async function saveFor(personId: number) {
		if (!detail || !sum) return;
		const before = (await api('/api/goals')).goals.map((g: { id: number }) => g.id);
		const r = await call(() => api('/api/goals', { action: 'save', personId, name: detail!.trip.name, kind: 'once', due: detail!.trip.month, amountExpr: String(sum!.plan / 100) }));
		const made = (r as { goals: { id: number }[] } | null)?.goals.find((g) => !before.includes(g.id));
		if (made) await tell({ action: 'trip', id: detail.trip.id, goalId: made.id });
		saver = false;
	}
</script>

<div class="head">
	<div>
		<h1>{detail ? detail.trip.name : t('trips.title')} <HelpIcon topic="trips.screen" /></h1>
		<p class="remind">{detail ? monthName(detail.trip.month) : t('trips.remind')}</p>
	</div>
	{#if detail}
		<button class="pill" onclick={loadList}><ChevronLeft size={16} class="flip" /> {t('trips.back')}</button>
	{:else}
		<button class="pill" onclick={() => (form = { name: '', month: thisMonth(), currency: 'EUR', rate: '' })}><Plus size={16} /> {t('trips.add')}</button>
	{/if}
</div>

{#if problem}<p class="error" role="alert">{problem}</p>{/if}

{#if detail && sum}
	{@const tr = detail.trip}
	<section class="card">
		<div class="fields">
			<label>{t('trip.name')}<input value={tr.name} maxlength="120" onchange={(e) => tell({ action: 'trip', id: tr.id, name: e.currentTarget.value })} /></label>
			<label>{t('trip.month')}<input type="month" value={tr.month} onchange={(e) => tell({ action: 'trip', id: tr.id, month: e.currentTarget.value })} /></label>
			<label>{t('trip.currency')}<input class="short" value={tr.currency} maxlength="3" onchange={(e) => tell({ action: 'trip', id: tr.id, currency: e.currentTarget.value })} /></label>
			<label><span>{t('trip.rate')} <HelpIcon topic="trips.currency" size={15} /></span><input class="short num" inputmode="decimal" value={tr.rate || ''} placeholder="3.9" onchange={(e) => tell({ action: 'trip', id: tr.id, rate: e.currentTarget.value })} /></label>
		</div>
		<dl class="sum">
			<div><dt>{t('trip.plan')}</dt><dd class="num">{fmt(sum.plan, i18n.locale)}</dd></div>
			<div><dt>{t('trip.fact')}</dt><dd class="num">{fmt(sum.fact, i18n.locale)}{#if sum.cur} <small>· {t('trip.inCurrency')} {fmt(sum.cur, i18n.locale)} {tr.currency}</small>{/if}</dd></div>
			<div><dt>{t('trip.left')}</dt><dd class="num big {sign(sum.left)}">{fmt(sum.left, i18n.locale, { sign: true })}</dd></div>
			{#each detail.people as p (p.id)}
				<div class="sep"><dt><span class="dot" style:--c={tint(p)}></span> {p.name}</dt><dd class="num">{fmt(sum.paid[p.id], i18n.locale)}</dd></div>
			{/each}
		</dl>
		{#if detail.goal}
			<p class="note"><a href="/future"><PiggyBank size={14} /> {t('trip.saving')}</a>: {t('trip.saved')} <span class="num">{fmt(detail.goal.saved, i18n.locale)}</span> / <span class="num">{fmt(detail.goal.amount, i18n.locale)}</span></p>
		{:else if sum.plan > 0 && tr.month >= thisMonth()}
			{#if saver}
				<p class="note">{t('trip.save.who')}: {#each detail.people as p (p.id)}<button class="mini" onclick={() => saveFor(p.id)}>{p.name}</button>{/each}</p>
			{:else}
				<button class="pill" onclick={() => (saver = true)}><PiggyBank size={16} /> {t('trip.save')}</button>
			{/if}
		{/if}
	</section>

	<ViewSwitch people={detail.people} />
	<section class="card table" style:--c={tint(who ?? undefined)}>
		{#if !who}<p class="note top">{t('trip.pickPerson')}</p>{/if}
		<div class="grid thead" class:all={!who} aria-hidden="true">
			<span>{t('trip.article')}</span><span class="r">{t('trip.plan')}</span>
			{#if who}<span class="r">₪</span><span class="r">{tr.currency}</span>{:else}{#each detail.people as p (p.id)}<span class="r">{p.name}</span>{/each}{/if}
			<span class="r">{t('trip.fact')}</span><span class="r">{t('trip.left')}</span><span></span>
		</div>
		{#each sum.rows as r (r.article.id)}
			{@const a = r.article}
			<div class="grid row" class:all={!who}>
				<input class="name" data-art={a.id} value={a.name} maxlength="80" aria-label={t('trip.article')} onchange={(e) => tell({ action: 'article', id: a.id, name: e.currentTarget.value })} />
				<Comment text={comments.map[`trip:${a.id}:plan`]} onSave={(x) => saveComment(`trip:${a.id}:plan`, x)}><AmountInput quiet col="trip-plan" label="{t('trip.plan')}: {a.name}" value={a.plan} expr={a.planExpr} onCommit={(x) => act({ action: 'article', id: a.id, planExpr: x })} /></Comment>
				{#if who}
					{@const f = factOf(a.id, who.id)}
					<Comment text={comments.map[`trip:${a.id}:${who.id}:ils`]} onSave={(x) => saveComment(`trip:${a.id}:${who.id}:ils`, x)}><AmountInput col="trip-ils" label="₪: {a.name}" value={f?.ils ?? null} expr={f?.ilsExpr ?? null} onCommit={(x) => act({ action: 'fact', articleId: a.id, personId: who.id, ilsExpr: x })} /></Comment>
					<Comment text={comments.map[`trip:${a.id}:${who.id}:cur`]} onSave={(x) => saveComment(`trip:${a.id}:${who.id}:cur`, x)}><AmountInput col="trip-cur" label="{tr.currency}: {a.name}" value={f?.cur ?? null} expr={f?.curExpr ?? null} onCommit={(x) => act({ action: 'fact', articleId: a.id, personId: who.id, curExpr: x })} /></Comment>
				{:else}
					{#each detail.people as p (p.id)}<span class="r num">{r.paid[p.id] ? fmt(r.paid[p.id], i18n.locale) : ''}</span>{/each}
				{/if}
				<span class="r num strong">{r.fact ? fmt(r.fact, i18n.locale) : ''}</span>
				<span class="r num left {sign(r.left)}">{r.plan || r.fact ? fmt(r.left, i18n.locale, { sign: true }) : ''}</span>
				<button class="icon" aria-label="{t('trip.remove')}: {a.name}" onclick={() => tell({ action: 'article', id: a.id, remove: true })}><X size={14} /></button>
			</div>
		{/each}
		<div class="grid total" class:all={!who}>
			<span>{t('trip.total')}</span><span class="r num">{fmt(sum.plan, i18n.locale)}</span>
			{#if who}<span class="r num">{fmt(sum.paid[who.id], i18n.locale)}</span><span></span>{:else}{#each detail.people as p (p.id)}<span class="r num">{fmt(sum.paid[p.id], i18n.locale)}</span>{/each}{/if}
			<span class="r num">{fmt(sum.fact, i18n.locale)}</span><span class="r num {sign(sum.left)}">{fmt(sum.left, i18n.locale, { sign: true })}</span><span></span>
		</div>
		<div class="adds">
			<button class="pill" onclick={addArticle}><Plus size={16} /> {t('trip.addArticle')}</button>
			<HelpIcon topic="trips.table" />
			<span class="grow"></span>
			<button class="link danger" onclick={remove}>{t('trip.delete')}</button>
		</div>
	</section>
{:else if list}
	{#if !list.trips.length}
		<p class="note card">{t('trips.empty')}</p>
	{:else}
		<ul class="cards">
			{#each list.trips as tr (tr.id)}
				{@const pct = tr.plan ? Math.min(100, Math.round((tr.fact / tr.plan) * 100)) : 0}
				<li>
					<button class="trip" onclick={() => open(tr.id)}>
						<span class="ttop"><b>{tr.name}</b><span class="muted">{monthName(tr.month)}</span></span>
						{#if tr.plan}<span class="bar" class:over={tr.fact > tr.plan} aria-hidden="true"><i style:width="{pct}%"></i></span>{/if}
						<span class="tsub">
							<span>{t('trip.fact')} <b class="num">{fmt(tr.fact, i18n.locale)}</b>{#if tr.plan} / <span class="num">{fmt(tr.plan, i18n.locale)}</span>{/if}</span>
							<span>{#each list.people as p (p.id)}{#if tr.paid[p.id]}<span class="who"><span class="dot" style:--c={tint(p)}></span><span class="num">{fmt(tr.paid[p.id], i18n.locale)}</span></span>{/if}{/each}</span>
						</span>
					</button>
				</li>
			{/each}
		</ul>
	{/if}
{/if}

{#if form}
	{@const f = form}
	<div class="backdrop" role="presentation" onclick={() => (form = null)}></div>
	<div class="sheet" role="dialog" aria-label={t('trip.new')}>
		<header><b>{t('trip.new')}</b><button class="link" onclick={() => (form = null)}>{t('cancel')}</button></header>
		<div class="fields col">
			<!-- svelte-ignore a11y_autofocus -->
			<label>{t('trip.name')}<input bind:value={f.name} maxlength="120" autofocus /></label>
			<label>{t('trip.month')}<input type="month" bind:value={f.month} /></label>
			<label>{t('trip.currency')}<input bind:value={f.currency} maxlength="3" /></label>
			<label>{t('trip.rate')}<input class="num" inputmode="decimal" bind:value={f.rate} placeholder="3.9" /></label>
		</div>
		<button class="primary" disabled={!f.name.trim() || !f.month} onclick={create}>{t('trip.create')}</button>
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
	.card {
		margin-bottom: 12px;
		padding: 12px 14px;
		border-radius: var(--r);
		background: var(--surface);
	}
	.card.table {
		border-inline-start: 4px solid var(--c);
		container-type: inline-size;
	}
	.pill {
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
	:global([dir='rtl'] .flip) {
		transform: scaleX(-1);
	}
	.fields {
		display: flex;
		flex-wrap: wrap;
		gap: 8px 12px;
	}
	.fields.col {
		flex-direction: column;
	}
	.fields label {
		display: flex;
		flex-direction: column;
		gap: 4px;
		flex: 1 1 9em;
		font-size: 13px;
		color: var(--muted);
	}
	.fields input {
		box-sizing: border-box;
		width: 100%;
		min-height: 40px;
		padding: 0 10px;
		border: 1px solid var(--line);
		border-radius: 10px;
		background: var(--bg);
		color: var(--text);
		font-size: 16px;
	}
	.sum {
		display: flex;
		flex-wrap: wrap;
		gap: 6px 20px;
		margin: 12px 0 0;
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
		display: flex;
		align-items: center;
		gap: 6px;
		font-size: 12px;
		color: var(--muted);
	}
	.sum dd {
		margin: 0;
		font-weight: 700;
	}
	.sum .big {
		font-size: 20px;
		font-weight: 800;
	}
	.sum small {
		font-weight: 400;
		color: var(--muted);
	}
	.dot {
		display: inline-block;
		flex: none;
		width: 10px;
		height: 10px;
		border-radius: 50%;
		background: var(--c);
	}
	.note {
		margin: 10px 0 0;
		font-size: 13px;
		color: var(--muted);
	}
	.note.top {
		margin: 0 0 8px;
	}
	.note a {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		color: inherit;
	}
	.mini {
		margin-inline-start: 6px;
		min-height: 32px;
		padding: 0 12px;
		border: 1px solid var(--line);
		border-radius: 999px;
		background: none;
		cursor: pointer;
	}
	.card > .pill {
		margin-top: 10px;
	}
	.grid {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 5.4em 6em 5.6em 7em 6.4em 26px;
		align-items: center;
		gap: 2px 4px;
	}
	.r {
		text-align: right;
		padding-inline: 6px;
	}
	.thead {
		margin-bottom: 2px;
		font-size: 11px;
		font-weight: 700;
		letter-spacing: 0.04em;
		text-transform: uppercase;
		color: var(--muted);
	}
	.thead span:first-child,
	.total span:first-child {
		padding-inline-start: 8px;
	}
	.row {
		border-top: 1px solid var(--line);
		padding: 2px 0;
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
	.name:hover {
		border-color: var(--line);
	}
	.name:focus {
		outline: none;
		border-color: var(--text);
		background: var(--bg);
	}
	.strong {
		font-weight: 700;
	}
	.left {
		font-size: 13px;
		font-weight: 600;
	}
	.icon {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 26px;
		height: 30px;
		padding: 0;
		border: none;
		background: none;
		color: var(--muted);
		cursor: pointer;
	}
	.total {
		padding-top: 8px;
		border-top: 2px solid var(--line);
		font-weight: 800;
	}
	.adds {
		display: flex;
		align-items: center;
		gap: 8px;
		margin-top: 10px;
	}
	.grow {
		flex: 1;
	}
	.link {
		border: none;
		background: none;
		font-weight: 600;
		cursor: pointer;
	}
	.link.danger {
		font-weight: 400;
		font-size: 13px;
		color: var(--down);
	}
	/* a phone: the article's name takes a line; under it the plan and the two sums; under them — spent and left */
	@container (max-width: 560px) {
		.grid {
			grid-template-columns: 1fr 1fr 1fr 26px;
		}
		.thead span:nth-child(1),
		.thead span:nth-child(5),
		.thead span:nth-child(6) {
			display: none;
		}
		.row > .name,
		.total > span:first-child {
			grid-column: 1 / 4;
			grid-row: 1;
		}
		.row > .icon {
			grid-column: 4;
			grid-row: 1;
		}
		.row > .name {
			font-weight: 600;
		}
		.row > :nth-child(5),
		.total > :nth-child(5) {
			grid-column: 1 / 3;
			grid-row: 3;
			text-align: start;
			padding-inline-start: 8px;
			font-size: 13px;
		}
		.row > :nth-child(6),
		.total > :nth-child(6) {
			grid-column: 3;
			grid-row: 3;
		}
		.row {
			padding-bottom: 6px;
		}
	}
	.cards {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
		gap: 10px;
	}
	.trip {
		width: 100%;
		display: flex;
		flex-direction: column;
		gap: 8px;
		padding: 12px 14px;
		border: none;
		border-radius: var(--r);
		background: var(--surface);
		text-align: start;
		cursor: pointer;
	}
	.ttop,
	.tsub {
		display: flex;
		justify-content: space-between;
		gap: 8px;
	}
	.ttop b {
		font-size: 17px;
	}
	.tsub {
		flex-wrap: wrap;
		font-size: 13px;
		color: var(--muted);
	}
	.who {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		margin-inline-start: 10px;
	}
	.muted {
		color: var(--muted);
	}
	.bar {
		height: 6px;
		border-radius: 3px;
		background: var(--surface-2);
		overflow: hidden;
	}
	.bar i {
		display: block;
		height: 100%;
		background: var(--up);
	}
	.bar.over i {
		background: var(--down);
	}
	.error {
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
		gap: 12px;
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
	.primary {
		min-height: 46px;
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
</style>
