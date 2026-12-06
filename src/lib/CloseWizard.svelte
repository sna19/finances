<script lang="ts">
	import { untrack, type Snippet } from 'svelte';
	import Check from '@lucide/svelte/icons/check';
	import CircleAlert from '@lucide/svelte/icons/circle-alert';
	import FileSpreadsheet from '@lucide/svelte/icons/file-spreadsheet';
	import Landmark from '@lucide/svelte/icons/landmark';
	import Undo2 from '@lucide/svelte/icons/undo-2';
	import Ban from '@lucide/svelte/icons/ban';
	import Lock from '@lucide/svelte/icons/lock';
	import Plus from '@lucide/svelte/icons/plus';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import ProposalLine from './ProposalLine.svelte';
	import type { Proposal } from './proposals.js';
	import HelpIcon from './help/HelpIcon.svelte';
	import AmountInput from './AmountInput.svelte';
	import CategoryPick from './CategoryPick.svelte';
	import Money from './Money.svelte';
	import { CLOSE_STEPS, stepLeft, type BankLine, type Closing, type CloseStep, type Recurring } from './closing.js';
	import type { Category } from './frame.js';
	import { addMonths, evalAmount, fmt } from './money.js';
	import { count, i18n, monthName, t, type Key } from './i18n.svelte.js';
	import { api } from './ui.svelte.js';

	/**
	 * The month's closing, step by step (6.12.2026, the spec «Шаги закрытия»): the statements, the bank's standing
	 * orders, what did not come and what is new, the reckoning, the shared expenses, the conclusions — and «close».
	 * Any step on any day; where it stopped is kept with the month. Nothing here blocks the closing: what is left is shown.
	 */
	interface Props {
		month: string;
		categories: Category[];
		people: { id: number; name: string; tint: string }[];
		/** charged by the balance and not put into categories; null — nothing to compare */
		unsorted: number | null;
		/** planned and not paid */
		unpaid: { n: number; sum: number };
		/** left to pass between the two for the shared expenses; null — nothing shared */
		settleRest: number | null;
		/** the month's plan against its fact */
		results: Snippet;
		conclusions: Snippet;
		hasNote: boolean;
		/** the month's numbers changed here: the screen reads them again */
		onChanged: () => void;
		onClose: () => Promise<boolean>;
		/** the categories planned and not paid, shown in the table */
		onShowUnpaid: () => void;
	}
	let { month, categories, people, unsorted, unpaid, settleRest, results, conclusions, hasNote, onChanged, onClose, onShowUnpaid }: Props = $props();

	let c = $state<(Closing & { proposals: Proposal[] }) | null>(null);
	let own = $state('');
	let problem = $state<string | null>(null);
	let busy = $state(false);
	/** the step on screen, 1..7 */
	let at = $state(1);
	let linking = $state<number | null>(null);

	/** the month whose closing is on screen: the step kept with the month is taken once, not on every reload */
	let shown: string | null = null;
	async function load(m: string) {
		try {
			c = await api(`/api/close?m=${m}`);
			if (shown !== m) at = Math.min(Math.max(c!.step, 1), CLOSE_STEPS.length);
			shown = m;
			problem = null;
		} catch (e) {
			problem = (e as Error).message;
		}
	}
	$effect(() => {
		const m = month;
		untrack(() => load(m));
	});
	async function act(body: Record<string, unknown>, changes = false) {
		busy = true;
		try {
			c = await api('/api/close', { month, ...body });
			problem = null;
			if (changes) onChanged();
			return null;
		} catch (e) {
			return (problem = (e as Error).message);
		} finally {
			busy = false;
		}
	}
	function go(n: number) {
		at = n;
		if (c && n > c.step) act({ action: 'step', step: n });
	}

	const step = $derived(CLOSE_STEPS[at - 1]);
	const person = (id: number) => people.find((p) => p.id === id);
	const catName = (id: number | null) => categories.find((x) => x.id === id)?.name ?? '—';
	/** what is still to do in a step: from the server's closing, or from the month's own numbers */
	const left = (s: CloseStep): number => {
		if (!c) return 0;
		if (s === 'check') return (unsorted ? 1 : 0) + c.cards.filter((x) => x.n && x.line !== null && x.line !== x.sum).length;
		if (s === 'shared') return settleRest && settleRest > 0 ? 1 : 0;
		if (s === 'conclusions') return (hasNote ? 0 : 1) + c.proposals.filter((p) => p.status === 'wait').length;
		if (s === 'close') return 0;
		return stepLeft(c, s);
	};
	const linked = $derived((c?.bank ?? []).filter((b) => !b.noLink));
	const unlinked = $derived((c?.bank ?? []).filter((b) => b.noLink));
	const toConfirm = $derived(linked.filter((b) => b.categoryId !== null && !b.expense && !b.skipped && b.amount !== null));
	const skippedLines = $derived((c?.bank ?? []).filter((b) => b.skipped));
	const nothingMissing = $derived(!!c && !c.expected.length && !c.missing.length && !c.fresh.length && !skippedLines.length);

	const next = $derived(addMonths(month, 1));
	async function addOwn(e: SubmitEvent) {
		e.preventDefault();
		if (own.trim() && !(await act({ action: 'own', text: own }))) own = '';
	}

	const commitAmount = (b: BankLine) => async (text: string) => {
		const v = evalAmount(text);
		if (v === null) return t('close.bank.sum');
		if (b.categoryId === null) return t('close.bank.needCat');
		return act({ action: 'confirm', ids: [b.id], amounts: { [b.id]: v } }, true);
	};
</script>

{#snippet answers(kind: string, id: string | number, value: string | undefined, options: [string, Key][])}
	<div class="ans" role="radiogroup">
		{#each options as [v, k] (v)}
			<button type="button" role="radio" aria-checked={value === v} class:on={value === v} disabled={busy} onclick={() => act({ action: 'answer', kind, id, value: value === v ? null : v })}>{t(k)}</button>
		{/each}
	</div>
{/snippet}

{#snippet monthly(r: Recurring, kind: 'missing' | 'fresh')}
	<li class="item">
		<span class="what"><b>{r.merchant}</b><small>{catName(r.categoryId)}{r.card ? ` · ••${r.card}` : ''} · {t('close.last')} {monthName(r.last)}</small></span>
		<span class="sum"><Money value={r.amount} /></span>
		{#if kind === 'missing'}{@render answers('missing', r.id, c?.data.missing?.[r.id], [['wait', 'close.wait'], ['stopped', 'close.stopped']])}
		{:else}{@render answers('fresh', r.id, c?.data.fresh?.[r.id], [['yes', 'close.isNew'], ['no', 'close.notNew']])}{/if}
	</li>
{/snippet}

<div class="wizard">
	<div class="head">
		<b>{t('close.stepOf').replace('{n}', String(at)).replace('{of}', String(CLOSE_STEPS.length))}</b>
		<HelpIcon topic="close.steps" size={16} />
	</div>
	<ol class="chips" aria-label={t('close.title')}>
		{#each CLOSE_STEPS as s, i (s)}
			{@const n = left(s)}
			<li>
				<button type="button" class:on={at === i + 1} class:done={!!c && i + 1 <= c.step && !n} class:due={!!c && i + 1 <= c.step && n > 0} aria-current={at === i + 1 ? 'step' : undefined} onclick={() => go(i + 1)} title={t(`close.step.${s}`)}>
					<i>{#if c && i + 1 <= c.step && !n}<Check size={12} />{:else}{i + 1}{/if}</i><span>{t(`close.step.${s}`)}</span>
				</button>
			</li>
		{/each}
	</ol>
	{#if problem}<p class="error" role="alert">{problem}</p>{/if}

	{#if c}
		<div class="body">
			<h4>{t(`close.step.${step}`)}</h4>
			{#if step === 'statements'}
				<p class="status" class:ok={c.statements === 'written' && !c.waiting}>
					{#if c.statements === 'none'}<CircleAlert size={16} /> {t('close.stm.none')}
					{:else if c.waiting}<CircleAlert size={16} /> {t('close.stm.waiting')}: {c.waiting}
					{:else}<Check size={16} /> {t('close.stm.written')}{/if}
				</p>
				{#if c.cards.length}
					<ul class="list">
						{#each c.cards as x (x.accountId)}
							<li class="item">
								<span class="what"><b>{x.name}</b><small style:color={person(x.personId)?.tint}>{x.last4 ? `••${x.last4}` : ''} {person(x.personId)?.name ?? ''}</small></span>
								{#if x.n}<span class="sum"><Money value={x.sum} /><small>{count(x.n, 'stm.ops')}</small></span>
								{:else}<span class="miss">{t('close.card.none')}</span>{/if}
							</li>
						{/each}
					</ul>
				{/if}
				<a class="btn" href="/statements?m={month}"><FileSpreadsheet size={16} /> {t('close.openStatements')}</a>
			{:else if step === 'bank'}
				<p class="hint">{t('close.bank.hint')} <HelpIcon topic="close.bank" size={15} /></p>
				{#if !c.bank.length}<p class="status ok"><Check size={16} /> {t('close.bank.empty')}</p>{/if}
				<ul class="list">
					{#each linked as b (b.id)}
						<li class="item bank" class:skipped={b.skipped}>
							<span class="what">
								<b><span class="dot" style:--c={person(b.personId)?.tint}></span>{b.label || '—'}</b>
								{#if b.categoryId !== null && linking !== b.id}<button type="button" class="lnk" onclick={() => (linking = b.id)}>{catName(b.categoryId)}</button>
								{:else}
									<div class="link">
										<CategoryPick {categories} value={b.categoryId} max={0} label={t('close.bank.link')} onPick={(id) => ((linking = null), act({ action: 'link', id: b.id, categoryId: id }, true))} />
										<button type="button" class="lnk" onclick={() => ((linking = null), act({ action: 'link', id: b.id, noLink: true }))}>{t('close.bank.noLink')}</button>
									</div>
								{/if}
							</span>
							<span class="amt">
								{#if b.skipped}<span class="miss">{t('close.bank.skipped')}</span>
								{:else}<AmountInput value={b.expense?.amount ?? b.amount} expr={b.expense ? String(b.expense.amount / 100) : b.amount !== null ? String(b.amount / 100) : null} label={b.label} col="close-bank" onCommit={commitAmount(b)} />{/if}
							</span>
							<span class="acts">
								{#if b.expense}
									<span class="okmark" title={t('close.bank.confirmed')}><Check size={16} /></span>
									<button type="button" class="icon" aria-label="{t('close.bank.unconfirm')}: {b.label}" title={t('close.bank.unconfirm')} disabled={busy} onclick={() => act({ action: 'unconfirm', id: b.id }, true)}><Undo2 size={16} /></button>
								{:else if b.skipped}
									<button type="button" class="icon" aria-label="{t('close.bank.unskip')}: {b.label}" title={t('close.bank.unskip')} disabled={busy} onclick={() => act({ action: 'skip', id: b.id, on: false })}><Undo2 size={16} /></button>
								{:else}
									<button type="button" class="icon" aria-label="{t('close.bank.confirm')}: {b.label}" title={t('close.bank.confirm')} disabled={busy || b.categoryId === null || b.amount === null} onclick={() => act({ action: 'confirm', ids: [b.id] }, true)}><Check size={16} /></button>
									<button type="button" class="icon" aria-label="{t('close.bank.skip')}: {b.label}" title={t('close.bank.skip')} disabled={busy} onclick={() => act({ action: 'skip', id: b.id, on: true }, true)}><Ban size={16} /></button>
								{/if}
							</span>
						</li>
					{/each}
				</ul>
				{#if toConfirm.length}
					<button type="button" class="primary" disabled={busy} onclick={() => act({ action: 'confirm' }, true)}><Landmark size={16} /> {t('close.bank.confirmAll')} · {toConfirm.length} · {fmt(toConfirm.reduce((n, b) => n + (b.amount ?? 0), 0), i18n.locale)} ₪</button>
				{/if}
				{#if unlinked.length}
					<details class="more">
						<summary>{t('close.bank.unlinked')} · {unlinked.length}</summary>
						<ul class="list">
							{#each unlinked as b (b.id)}
								<li class="item">
									<span class="what"><b><span class="dot" style:--c={person(b.personId)?.tint}></span>{b.label || '—'}</b></span>
									<span class="sum"><Money value={b.amount ?? 0} /></span>
									<div class="link"><CategoryPick {categories} value={null} max={0} label={t('close.bank.link')} onPick={(id) => act({ action: 'link', id: b.id, categoryId: id }, true)} /></div>
								</li>
							{/each}
						</ul>
					</details>
				{/if}
			{:else if step === 'missing'}
				<p class="hint">{t('close.miss.hint')} <HelpIcon topic="close.missing" size={15} /></p>
				{#if nothingMissing}<p class="status ok"><Check size={16} /> {t('close.allCame')}</p>{/if}
				{#if c.expected.length}
					<h5>{t('close.miss.expected')}</h5>
					<ul class="list">
						{#each c.expected as e (e.id)}
							<li class="item">
								<span class="what"><b>{e.merchant} <span class="tag">{e.n}/{e.of}</span></b><small>{catName(e.categoryId)}{e.card ? ` · ••${e.card}` : ''}</small></span>
								<span class="sum"><Money value={e.amount} /></span>
								<div class="ans">
									<button type="button" disabled={busy} onclick={() => act({ action: 'answer', kind: 'expected', id: e.id, value: 'wait' })}>{t('close.wait')}</button>
									<button type="button" disabled={busy} onclick={() => act({ action: 'answer', kind: 'expected', id: e.id, value: 'close' })}>{t('close.expected.close')}</button>
								</div>
							</li>
						{/each}
					</ul>
				{/if}
				{#if skippedLines.length}
					<h5>{t('close.miss.bank')}</h5>
					<ul class="list">
						{#each skippedLines as b (b.id)}
							<li class="item">
								<span class="what"><b>{b.label}</b><small>{catName(b.categoryId)}</small></span>
								<span class="sum"><Money value={b.amount ?? 0} /></span>
								{@render answers('line', b.id, c.data.missing?.[`line:${b.id}`], [['wait', 'close.wait'], ['stopped', 'close.stopped']])}
							</li>
						{/each}
					</ul>
				{/if}
				{#if c.missing.length}
					<h5>{t('close.miss.monthly')}</h5>
					<ul class="list">{#each c.missing as r (r.id)}{@render monthly(r, 'missing')}{/each}</ul>
				{/if}
				{#if c.fresh.length}
					<h5>{t('close.miss.fresh')}</h5>
					<ul class="list">{#each c.fresh as r (r.id)}{@render monthly(r, 'fresh')}{/each}</ul>
				{/if}
			{:else if step === 'check'}
				<ul class="checks">
					{#each c.cards.filter((x) => x.n && x.line !== null) as x (x.accountId)}
						<li class:ok={x.line === x.sum}>
							{#if x.line === x.sum}<Check size={16} /><span>{x.name}: {t('stm.card.match')}</span>
							{:else}<CircleAlert size={16} /><span>{x.name}: {t('close.check.card')} <Money value={x.sum} cents="none" />, {t('close.check.line')} <Money value={x.line ?? 0} cents="none" /></span>{/if}
						</li>
					{/each}
					{#if unsorted !== null}
						<li class:ok={unsorted === 0}>
							{#if unsorted > 0}<CircleAlert size={16} /><span>{t('month.check.unsorted')}: <Money value={unsorted} cents="none" /></span>
							{:else if unsorted < 0}<CircleAlert size={16} /><span>{t('month.check.oversorted')}: <Money value={-unsorted} cents="none" /></span>
							{:else}<Check size={16} /><span>{t('month.check.sorted')}</span>{/if}
						</li>
					{/if}
					<li class:ok={!unpaid.n}>
						{#if unpaid.n}<CircleAlert size={16} /><span>{t('month.check.unpaid')}: {unpaid.n} · <Money value={unpaid.sum} cents="none" /> <button type="button" class="lnk" onclick={onShowUnpaid}>{t('month.show')}</button></span>
						{:else}<Check size={16} /><span>{t('month.check.unpaid.ok')}</span>{/if}
					</li>
				</ul>
				<p class="hint">{t('close.check.hint')}</p>
				{@render results()}
			{:else if step === 'shared'}
				{#if settleRest === null}<p class="status ok"><Check size={16} /> {t('close.shared.none')}</p>
				{:else if settleRest > 0}<p class="status"><CircleAlert size={16} /> {t('month.check.settle')}: <Money value={settleRest} cents="none" /></p>
				{:else}<p class="status ok"><Check size={16} /> {t('month.check.settled')}</p>{/if}
				{#if settleRest !== null}<a class="btn" href="#settle">{t('close.shared.show')}</a>{/if}
			{:else if step === 'conclusions'}
				{@render conclusions()}
				<p class="hint">{t('close.concl.hint')}</p>
				<h5 class="ph">{t('prop.title')} {monthName(next).toLocaleLowerCase(i18n.locale)} <HelpIcon topic="close.proposals" size={15} /></h5>
				{#if !c.proposals.length}<p class="hint">{t('prop.none')}</p>{/if}
				<ul class="list">
					{#each c.proposals as p (`${p.kind}|${p.key}`)}
						<ProposalLine {p} {categories} {next}>
							{#if p.kind === 'own'}
								<button type="button" class="icon" aria-label="{t('prop.own.remove')}: {p.label}" title={t('prop.own.remove')} disabled={busy} onclick={() => act({ action: 'propose', kind: p.kind, key: p.key, value: 'no' }, true)}><Trash2 size={16} /></button>
							{:else}
								<div class="ans" role="radiogroup" aria-label={p.label}>
									{#each [['yes', 'prop.yes'], ['no', 'prop.no']] as const as [v, k] (v)}
										<button type="button" role="radio" aria-checked={p.status === v} class:on={p.status === v} disabled={busy} onclick={() => act({ action: 'propose', kind: p.kind, key: p.key, value: p.status === v ? null : v }, true)}>{t(k)}</button>
									{/each}
								</div>
							{/if}
						</ProposalLine>
					{/each}
				</ul>
				<form class="own" onsubmit={addOwn}>
					<input bind:value={own} maxlength="500" placeholder={t('prop.own.ph')} aria-label={t('prop.own.ph')} />
					<button type="submit" class="icon" aria-label={t('prop.own.add')} title={t('prop.own.add')} disabled={busy || !own.trim()}><Plus size={16} /></button>
				</form>
			{:else}
				<ul class="checks">
					{#each CLOSE_STEPS.slice(0, -1) as s, i (s)}
						{@const n = left(s)}
						<li class:ok={!n}>
							{#if n}<CircleAlert size={16} />{:else}<Check size={16} />{/if}
							<button type="button" class="lnk" onclick={() => go(i + 1)}>{t(`close.step.${s}`)}</button>{#if n}<span> · {t('close.left')}: {n}</span>{/if}
						</li>
					{/each}
				</ul>
				<p class="hint">{t('close.final.hint')}</p>
				<button type="button" class="primary" disabled={busy} onclick={onClose}><Lock size={15} /> {t('month.close')}</button>
			{/if}
		</div>
		<div class="nav">
			<button type="button" disabled={at === 1} onclick={() => go(at - 1)}>{t('close.back')}</button>
			{#if at < CLOSE_STEPS.length}<button type="button" class="next" onclick={() => go(at + 1)}>{t('close.next')}</button>{/if}
		</div>
	{/if}
</div>

<style>
	.wizard {
		display: grid;
		gap: 10px;
		margin-top: 10px;
		padding-top: 10px;
		border-top: 1px solid var(--line);
		container-type: inline-size;
	}
	.head {
		display: flex;
		align-items: center;
		gap: 6px;
	}
	.chips {
		display: flex;
		gap: 4px;
		margin: 0;
		padding: 0 0 2px;
		list-style: none;
		overflow-x: auto;
	}
	.chips button {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-height: 34px;
		padding: 0 10px 0 4px;
		border: 1px solid var(--line);
		border-radius: 999px;
		background: none;
		color: var(--muted);
		font-size: 13px;
		white-space: nowrap;
		cursor: pointer;
	}
	.chips i {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 24px;
		height: 24px;
		border-radius: 50%;
		background: var(--surface-2);
		font-style: normal;
		font-weight: 700;
		font-size: 12px;
	}
	.chips button.done i {
		background: var(--up);
		color: #fff;
	}
	.chips button.due i {
		background: var(--down);
		color: #fff;
	}
	.chips button.on {
		border-color: var(--text);
		color: var(--text);
		font-weight: 600;
	}
	/* where the seven names do not fit (a phone, the month's card on a computer), only the step on screen keeps its name */
	@container (max-width: 900px) {
		.chips button:not(.on) span {
			display: none;
		}
		.chips button:not(.on) {
			padding: 0 4px;
		}
	}
	.body {
		display: grid;
		gap: 8px;
	}
	h4,
	h5 {
		margin: 0;
	}
	h4 {
		font-size: 16px;
	}
	h5 {
		margin-top: 6px;
		font-size: 14px;
		color: var(--muted);
	}
	.hint {
		display: flex;
		align-items: center;
		gap: 4px;
		margin: 0;
		font-size: 13px;
		color: var(--muted);
	}
	.status {
		display: flex;
		align-items: center;
		gap: 6px;
		margin: 0;
		color: var(--down);
	}
	.status.ok {
		color: var(--up);
	}
	.list {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.item {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 4px 10px;
		padding: 8px 0;
		border-top: 1px solid var(--line);
	}
	.item.skipped .what b {
		color: var(--muted);
		text-decoration: line-through;
	}
	.what {
		flex: 1 1 160px;
		display: grid;
		gap: 2px;
		min-width: 0;
	}
	.what b {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		overflow-wrap: anywhere;
	}
	.what small {
		color: var(--muted);
		font-size: 12px;
	}
	.sum {
		display: grid;
		justify-items: end;
	}
	.sum small {
		color: var(--muted);
		font-size: 12px;
	}
	.amt {
		width: 7.5em;
	}
	.acts {
		display: flex;
		gap: 4px;
	}
	.miss {
		font-size: 13px;
		color: var(--down);
	}
	.okmark {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 36px;
		color: var(--up);
	}
	.icon {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 36px;
		height: 36px;
		border: 1px solid var(--line);
		border-radius: 10px;
		background: none;
		color: inherit;
		cursor: pointer;
	}
	.icon:disabled {
		opacity: 0.4;
	}
	.dot {
		flex: none;
		width: 9px;
		height: 9px;
		border-radius: 50%;
		background: var(--c);
	}
	.tag {
		padding: 0 6px;
		border-radius: 6px;
		background: var(--surface-2);
		font-size: 12px;
		font-weight: 400;
		color: var(--muted);
	}
	.link {
		display: grid;
		gap: 4px;
		flex-basis: 100%;
	}
	.lnk {
		padding: 0;
		border: none;
		background: none;
		color: inherit;
		font: inherit;
		font-size: 13px;
		text-align: start;
		text-decoration: underline;
		cursor: pointer;
	}
	.ph {
		display: flex;
		align-items: center;
		gap: 4px;
		margin-top: 10px;
	}
	.own {
		display: flex;
		gap: 6px;
		margin-top: 6px;
	}
	.own input {
		flex: 1;
		min-width: 0;
		min-height: 40px;
		padding: 0 10px;
		border: 1px solid var(--line);
		border-radius: 10px;
		background: var(--bg);
		color: inherit;
		font: inherit;
		font-size: 16px;
	}
	.own .icon {
		width: 40px;
		height: 40px;
	}
	.ans {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		flex-basis: 100%;
	}
	.ans button,
	.nav button,
	.btn {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-height: 36px;
		padding: 0 14px;
		border: 1px solid var(--line);
		border-radius: 999px;
		background: none;
		color: inherit;
		font-size: 14px;
		text-decoration: none;
		cursor: pointer;
	}
	.btn {
		justify-self: start;
	}
	.ans button.on {
		border-color: var(--text);
		background: var(--text);
		color: var(--bg);
		font-weight: 600;
	}
	.primary {
		justify-self: start;
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-height: 44px;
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
	.checks {
		display: grid;
		gap: 6px;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.checks li {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 6px;
		color: var(--down);
		font-size: 14px;
	}
	.checks li.ok {
		color: var(--up);
	}
	.checks li span,
	.checks li .lnk {
		color: var(--text);
	}
	.more summary {
		min-height: 36px;
		display: flex;
		align-items: center;
		font-size: 14px;
		color: var(--muted);
		cursor: pointer;
	}
	.nav {
		display: flex;
		justify-content: space-between;
		gap: 8px;
	}
	.nav .next {
		border-color: var(--text);
		font-weight: 600;
	}
	.error {
		margin: 0;
		color: var(--down);
	}
</style>
