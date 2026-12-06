<script lang="ts">
	import Check from '@lucide/svelte/icons/check';
	import CircleAlert from '@lucide/svelte/icons/circle-alert';
	import Lock from '@lucide/svelte/icons/lock';
	import LockOpen from '@lucide/svelte/icons/lock-open';
	import FileSpreadsheet from '@lucide/svelte/icons/file-spreadsheet';
	import HelpIcon from './help/HelpIcon.svelte';
	import { foldable } from './fold.js';
	import Money from './Money.svelte';
	import { phaseOf, type MonthState, type Review, type ReviewRow } from './month.js';
	import { i18n, monthName, t } from './i18n.svelte.js';

	/**
	 * Where the month stands and what comes next (owner 2.12.2026: планирование — в процессе — итоги). Planned: the
	 * plan's sum and «утвердить». Running: the plan is shut (opened on purpose, and what was approved is remembered).
	 * The running month is calm: nearly everything is paid by cards and comes with their statements after the month
	 * ends («в процессе месяца я практически не обновляю, сколько потрачено… большое обновление — после окончания»),
	 * so it does not count «spent» or «not paid» while it runs — only the cash written to the journal; the reckoning
	 * waits in «итоги и закрытие». Closed: its results and the owner's conclusions; nothing is changed until opened.
	 */
	interface Props {
		/** the month on screen: its statements are a link away */
		month: string;
		state: MonthState;
		review: Review;
		planOpen: boolean;
		/** the conclusions of the month before */
		prev: { month: string; note: string } | null;
		/** charged by the balance and not put into categories; null — the balance has no charges to compare with */
		unsorted: number | null;
		/** what is left to pass between the two for the shared expenses; null — nothing is shared, or one person is shown */
		settleRest: number | null;
		/** the records written to the journal this month */
		journal: { n: number; sum: number };
		/** the month's last day has passed: the statements are due, the month waits to be summed up */
		ended: boolean;
		onAct: (action: string, extra?: Record<string, unknown>) => Promise<boolean>;
		onPlanOpen: (open: boolean) => void;
		onFilter: (f: 'unpaid' | 'over') => void;
	}
	let { month, state: st, review, planOpen, prev, unsorted, settleRest, journal, ended, onAct, onPlanOpen, onFilter }: Props = $props();

	const phase = $derived(phaseOf(st));
	let closing = $state(false);
	let note = $state('');
	$effect(() => {
		note = st.note ?? '';
	});
	const day = (iso: string | null) => (iso ? new Intl.DateTimeFormat(i18n.locale, { day: 'numeric', month: 'long' }).format(new Date(iso)) : '');
	const sum = (rows: ReviewRow[], f: (r: ReviewRow) => number) => rows.reduce((n, r) => n + f(r), 0);
	const overSum = $derived(sum(review.over, (r) => r.fact - r.plan));
	const unpaidSum = $derived(sum(review.unpaid, (r) => r.unpaid));
	const steps = ['plan', 'run', 'closed'] as const;
	async function close() {
		if (await onAct('close', { note })) closing = false;
	}
</script>

{#snippet results()}
	<dl class="res">
		<div><dt>{review.plan0 !== review.plan ? t('month.plan0') : t('frame.plan')}</dt><dd><Money value={review.plan0} cents="none" /></dd></div>
		{#if review.plan0 !== review.plan}<div><dt>{t('month.planNow')}</dt><dd><Money value={review.plan} cents="none" /></dd></div>{/if}
		<div><dt>{t('frame.fact')}</dt><dd><Money value={review.fact} cents="none" /></dd></div>
		<div><dt>{review.fact > review.plan ? t('month.over') : t('frame.left')}</dt><dd><Money value={review.plan - review.fact} sign tone cents="none" /></dd></div>
	</dl>
	{#if review.over.length}
		<h4>{t('month.over')}</h4>
		<ul class="rows">
			{#each review.over.slice(0, 5) as r (r.id)}<li><span>{r.name}{#if r.group}<small> · {r.group}</small>{/if}</span><b class="down"><Money value={r.fact - r.plan} sign cents="none" /></b></li>{/each}
		</ul>
	{/if}
	{#if review.saved.length}
		<h4>{t('month.saved')}</h4>
		<ul class="rows">
			{#each review.saved.slice(0, 5) as r (r.id)}<li><span>{r.name}{#if r.group}<small> · {r.group}</small>{/if}</span><b class="up"><Money value={r.plan - r.fact} cents="none" /></b></li>{/each}
		</ul>
	{/if}
{/snippet}

{#snippet changed()}
	{#if review.changed.length}
		<details>
			<summary>{t('month.changed')} · {review.changed.length}</summary>
			<ul class="rows">
				{#each review.changed as r (r.id)}<li><span>{r.name}{#if r.group}<small> · {r.group}</small>{/if}</span><b><Money value={r.plan0} cents="none" /> <span class="arrow">→</span> <Money value={r.plan} cents="none" /></b></li>{/each}
			</ul>
		</details>
	{/if}
{/snippet}

<!-- written at any time and kept at once: a draft must not be lost when the month's numbers are loaded again -->
{#snippet conclusions()}
	<label class="concl">
		<span>{t('month.note')}</span>
		<textarea rows="3" maxlength="4000" placeholder={t('month.note.ph')} bind:value={note} onchange={() => onAct('note', { note })}></textarea>
	</label>
{/snippet}

<section class="card" data-phase={phase} use:foldable={'cat:month'}>
	<header>
		<ol class="steps" aria-label={t('month.phase')}>
			{#each steps as s, i (s)}
				<li class:on={phase === s} class:done={steps.indexOf(phase) > i} aria-current={phase === s ? 'step' : undefined}>
					<i>{#if steps.indexOf(phase) > i}<Check size={12} />{:else}{i + 1}{/if}</i>{t(`month.step.${s}`)}
				</li>
			{/each}
		</ol>
		<HelpIcon topic="month.phases" />
	</header>

	{#if phase === 'plan'}
		<p class="line">{t('frame.plan')}: <b><Money value={review.plan} cents="none" /></b></p>
		{#if prev}
			<blockquote><small>{t('month.prevNote')} {monthName(prev.month)}</small>{prev.note}</blockquote>
		{/if}
		<p class="hint">{t('month.plan.hint')}</p>
		<div class="acts">
			<button class="primary" disabled={!review.plan} onclick={() => onAct('approve')}>{t('month.approve')}</button>
			<a class="btn" href="/statements?m={month}"><FileSpreadsheet size={15} /> {t('stm.title')}</a>
		</div>
	{:else if phase === 'run'}
		<p class="line">
			{t('month.approved')} {day(st.approvedAt)}{#if review.plan0 !== review.plan}: <Money value={review.plan0} cents="none" /> <span class="arrow">→</span> <b><Money value={review.plan} cents="none" /></b>{/if}
		</p>
		<p class="hint">{ended ? t('month.run.ended') : t('month.run.hint')}</p>
		{#if journal.n || review.over.length}
			<div class="chips">
				{#if journal.n}<a href="#journal">{t('journal.title')}: {journal.n} · <Money value={journal.sum} cents="none" /></a>{/if}
				{#if review.over.length}<button class="warn" onclick={() => onFilter('over')}>{t('filter.over')}: {review.over.length} · <Money value={overSum} sign cents="none" /></button>{/if}
			</div>
		{/if}
		{@render changed()}
		{#if planOpen}<p class="open"><LockOpen size={15} /> {t('month.planOpen.hint')}</p>{/if}
		<div class="acts">
			<button class:on={planOpen} aria-pressed={planOpen} onclick={() => onPlanOpen(!planOpen)}>{#if planOpen}<Lock size={15} /> {t('month.planShut')}{:else}<LockOpen size={15} /> {t('month.planOpen')}{/if}</button>
			<a class="btn" href="/statements?m={month}"><FileSpreadsheet size={15} /> {t('stm.title')}</a>
			<button class:on={closing} class:due={ended && !closing} aria-expanded={closing} onclick={() => (closing = !closing)}>{t('month.toClose')}</button>
			<button class="quiet" onclick={() => confirm(t('month.unapprove.ask')) && onAct('unapprove')}>{t('month.unapprove')}</button>
		</div>
		{#if closing}
			<div class="closing">
				<ul class="checks">
					<li class:ok={!review.unpaid.length}>
						{#if review.unpaid.length}<CircleAlert size={16} /><span>{t('month.check.unpaid')}: {review.unpaid.length} · <Money value={unpaidSum} cents="none" /> <button class="lnk" onclick={() => onFilter('unpaid')}>{t('month.show')}</button></span>
						{:else}<Check size={16} /><span>{t('month.check.unpaid.ok')}</span>{/if}
					</li>
					{#if unsorted !== null}
						<li class:ok={unsorted === 0}>
							{#if unsorted > 0}<CircleAlert size={16} /><span>{t('month.check.unsorted')}: <Money value={unsorted} cents="none" /> <a class="lnk" href="/statements?m={month}">{t('stm.title')}</a></span>
							{:else if unsorted < 0}<CircleAlert size={16} /><span>{t('month.check.oversorted')}: <Money value={-unsorted} cents="none" /></span>
							{:else}<Check size={16} /><span>{t('month.check.sorted')}</span>{/if}
						</li>
					{/if}
					{#if settleRest !== null}
						<li class:ok={settleRest <= 0}>
							{#if settleRest > 0}<CircleAlert size={16} /><span>{t('month.check.settle')}: <Money value={settleRest} cents="none" /></span>
							{:else}<Check size={16} /><span>{t('month.check.settled')}</span>{/if}
						</li>
					{/if}
				</ul>
				{@render results()}
				{@render conclusions()}
				<div class="acts">
					<button class="primary" onclick={close}><Lock size={15} /> {t('month.close')}</button>
				</div>
			</div>
		{/if}
	{:else}
		<p class="line"><Lock size={15} /> {t('month.closed')} {day(st.closedAt)}</p>
		{@render results()}
		{@render changed()}
		{@render conclusions()}
		<div class="acts">
			<button onclick={() => onAct('reopen')}><LockOpen size={15} /> {t('month.reopen')}</button>
			<a class="btn" href="/statements?m={month}"><FileSpreadsheet size={15} /> {t('stm.title')}</a>
		</div>
	{/if}
</section>

<style>
	.card {
		max-width: 600px;
		box-sizing: border-box;
		margin-bottom: 12px;
		padding: 12px 14px;
		border-radius: var(--r);
		background: var(--surface);
	}
	header {
		display: flex;
		align-items: center;
		gap: 8px;
	}
	header > :global(:last-child) {
		margin-inline-start: auto;
	}
	.steps {
		display: flex;
		flex-wrap: wrap;
		gap: 4px 10px;
		min-width: 0;
		margin: 0;
		padding: 0;
		list-style: none;
		font-size: 12.5px;
		color: var(--muted);
	}
	.steps li {
		display: inline-flex;
		align-items: center;
		gap: 6px;
	}
	.steps i {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 20px;
		height: 20px;
		border: 1px solid var(--line);
		border-radius: 50%;
		font-style: normal;
		font-size: 11px;
		font-weight: 700;
	}
	.steps .on {
		color: var(--text);
		font-weight: 700;
	}
	.steps .on i {
		border-color: var(--accent);
		background: var(--accent);
		color: var(--accent-text);
	}
	.steps .done i {
		border-color: var(--up);
		color: var(--up);
	}
	.line {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 4px 6px;
		margin: 10px 0 0;
	}
	.hint {
		font-size: 13px;
		color: var(--muted);
	}
	.hint {
		margin: 8px 0 0;
	}
	.arrow {
		color: var(--muted);
	}
	blockquote {
		margin: 10px 0 0;
		padding: 8px 12px;
		border-inline-start: 3px solid var(--line);
		border-radius: 4px;
		background: var(--bg);
		font-size: 14px;
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}
	blockquote small {
		display: block;
		margin-bottom: 2px;
		font-size: 12px;
		color: var(--muted);
	}
	.chips,
	.acts {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		margin-top: 10px;
	}
	.chips a,
	.chips button,
	.acts button,
	.acts .btn {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-height: 34px;
		padding: 0 12px;
		border: 1px solid var(--line);
		border-radius: 999px;
		background: none;
		font-size: 13px;
		color: inherit;
		text-decoration: none;
		cursor: pointer;
	}
	.chips a {
		color: inherit;
		text-decoration: none;
	}
	.chips .warn {
		border-color: var(--down);
	}
	.acts .due {
		border-color: var(--accent);
		box-shadow: inset 0 0 0 1px var(--accent);
		font-weight: 700;
	}
	.acts .primary {
		min-height: 40px;
		padding: 0 18px;
		border: none;
		background: var(--accent);
		color: var(--accent-text);
		font-size: 15px;
		font-weight: 700;
	}
	.acts .primary:disabled {
		opacity: 0.45;
	}
	.acts .on {
		border-color: var(--text);
		background: var(--text);
		color: var(--bg);
		font-weight: 600;
	}
	.acts .quiet {
		border-color: transparent;
		color: var(--muted);
		text-decoration: underline;
	}
	.open {
		display: flex;
		align-items: center;
		gap: 6px;
		margin: 10px 0 0;
		padding: 6px 10px;
		border-radius: 8px;
		box-shadow: inset 0 0 0 2px var(--accent);
		font-size: 13px;
	}
	.closing {
		margin-top: 12px;
		padding-top: 4px;
		border-top: 1px solid var(--line);
	}
	.checks {
		display: grid;
		gap: 6px;
		margin: 10px 0 0;
		padding: 0;
		list-style: none;
		font-size: 14px;
	}
	.checks li {
		display: grid;
		grid-template-columns: 16px minmax(0, 1fr);
		align-items: start;
		gap: 8px;
		color: var(--down);
	}
	.checks li.ok {
		color: var(--up);
	}
	.checks li > :global(svg) {
		margin-top: 2px;
	}
	.checks span {
		color: var(--text);
	}
	.lnk {
		padding: 0;
		border: none;
		background: none;
		color: inherit;
		font: inherit;
		text-decoration: underline;
		cursor: pointer;
	}
	.res {
		display: flex;
		flex-wrap: wrap;
		gap: 6px 20px;
		margin: 12px 0 0;
	}
	.res div {
		display: flex;
		flex-direction: column;
	}
	.res dt {
		font-size: 12px;
		color: var(--muted);
	}
	.res dd {
		margin: 0;
		font-size: 17px;
		font-weight: 700;
	}
	h4 {
		margin: 12px 0 2px;
		font-size: 12px;
		font-weight: 600;
		color: var(--muted);
	}
	.rows {
		margin: 0;
		padding: 0;
		list-style: none;
		font-size: 14px;
	}
	.rows li {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 12px;
		padding: 5px 0;
	}
	.rows li + li {
		border-top: 1px solid var(--line);
	}
	.rows small {
		color: var(--muted);
	}
	.rows b {
		flex: none;
		font-weight: 600;
	}
	details {
		margin-top: 10px;
		font-size: 13px;
	}
	summary {
		color: var(--muted);
		cursor: pointer;
	}
	.concl {
		display: grid;
		gap: 4px;
		margin-top: 12px;
	}
	.concl span {
		font-size: 13px;
		color: var(--muted);
	}
	textarea {
		box-sizing: border-box;
		width: 100%;
		min-height: 70px;
		padding: 8px 10px;
		border: 1px solid var(--line);
		border-radius: 10px;
		background: var(--bg);
		color: inherit;
		font: inherit;
		font-size: 16px;
		resize: vertical;
	}
</style>
