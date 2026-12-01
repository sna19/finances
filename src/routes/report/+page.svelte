<script lang="ts">
	import { onMount, tick } from 'svelte';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import ViewSwitch from '#lib/ViewSwitch.svelte';
	import HelpIcon from '#lib/help/HelpIcon.svelte';
	import type { Category } from '#lib/frame.js';
	import { personReport, reportMonths, type MonthCell, type PersonReport, type ReportValue } from '#lib/report.js';
	import { colorOf } from '#lib/palette.js';
	import { i18n, t } from '#lib/i18n.svelte.js';
	import { api, ui } from '#lib/ui.svelte.js';

	/**
	 * Stage 3 — the report by months, the spreadsheet's «סיכום»: groups and categories down, months across, what
	 * was spent (or planned), the change to the month before, the average and the total. One person, the other, or
	 * both with the family's line.
	 */
	interface Person {
		id: number;
		name: string;
		color: string;
	}
	let data = $state<{ people: Person[]; categories: Category[]; cells: MonthCell[] } | null>(null);
	let problem = $state<string | null>(null);
	let value = $state<ReportValue>('fact');
	let last = $state<number | null>(6);
	let delta = $state(false);
	let open = $state<Record<number, boolean>>({});
	let wraps = $state<HTMLDivElement[]>([]);

	const months = $derived(data ? reportMonths(data.cells, last, value) : []);
	const reports = $derived(data ? data.people.map((p) => personReport(p.id, data!.categories, data!.cells, months, value)) : []);
	const shown = $derived(ui.view === 'all' ? reports : reports.filter((r) => r.personId === ui.view));
	const family = $derived(months.map((_, i) => reports.reduce((s, r) => s + r.totals[i], 0)));
	const person = (id: number | null) => data?.people.find((p) => p.id === id);
	// one tree for the family (2.12.2026): everybody's numbers of a category together, group by group
	const together = $derived(data ? personReport(null, data.categories, data.cells, months, value) : null);
	const tint = (p: Person | undefined) => (p ? colorOf(p.color)[ui.dark ? 'dark' : 'light'] : 'var(--muted)');

	/** whole shekels: a year of months has to fit across */
	const sh = (agorot: number | null) => (agorot === null ? '' : new Intl.NumberFormat(i18n.locale, { maximumFractionDigits: 0 }).format(Math.round(agorot / 100)));
	const dsh = (agorot: number) => (agorot > 0 ? '+' : agorot < 0 ? '−' : '') + sh(Math.abs(agorot));
	function head(m: string) {
		const [y, mo] = m.split('-').map(Number);
		const name = new Intl.DateTimeFormat(i18n.locale, { month: 'short', timeZone: 'UTC' }).format(new Date(Date.UTC(y, mo - 1, 1))).replace('.', '');
		return `${name} ${String(y).slice(2)}`;
	}
	/** more spent than the month before is the bad direction; a bigger plan is neither */
	const dir = (d: number) => (value === 'plan' || !d ? '' : d > 0 ? 'down' : 'up');
	const avg = (list: number[]) => {
		const used = list.filter((v) => v);
		return used.length ? Math.round(used.reduce((s, v) => s + v, 0) / used.length) : 0;
	};

	async function scrollEnd() {
		await tick();
		// the latest month is what the eye wants: it stands at the far end
		for (const w of wraps) if (w) w.scrollLeft = i18n.lang === 'he' ? -w.scrollWidth : w.scrollWidth;
	}
	onMount(async () => {
		try {
			data = await api('/api/report');
		} catch (e) {
			problem = (e as Error).message;
		}
		scrollEnd();
	});
	$effect(() => {
		void [last, value, ui.view, i18n.lang];
		scrollEnd();
	});
</script>

{#snippet cells(values: (number | null)[], strong: boolean)}
	{#each values as v, i (i)}
		{@const prev = i > 0 ? values[i - 1] : null}
		<td class="num" class:strong>
			{sh(v)}
			{#if delta && v !== null && prev !== null && v !== prev}<small class={dir(v - prev)}>{dsh(v - prev)}</small>{/if}
		</td>
	{/each}
{/snippet}

{#snippet table(r: PersonReport, i: number)}
	{@const p = person(r.personId)}
	<section class="person" style:--c={tint(p)} aria-label={p?.name}>
		<h2>{#if p}<span class="dot"></span>{/if}{p?.name ?? t('report.together')}</h2>
		{#if !r.rows.length}
			<p class="note">{t('report.empty')}</p>
		{:else}
			<div class="wrap" bind:this={wraps[i]}>
				<table>
					<thead>
						<tr>
							<th class="name"></th>
							{#each months as m (m)}<th class="num">{head(m)}</th>{/each}
							<th class="num sumcol">{t('report.avg')}</th>
							<th class="num sumcol">{t('report.total')}</th>
						</tr>
					</thead>
					<tbody>
						{#each r.rows as row (row.id)}
							{#if !row.child || open[row.parentId ?? -1]}
								<tr class:group={row.isGroup} class:child={row.child} class:archived={row.archived}>
									<th class="name">
										{#if row.isGroup}
											<button aria-expanded={!!open[row.id]} aria-label="{t('report.cats')}: {row.name}" onclick={() => (open[row.id] = !open[row.id])}>
												{#if open[row.id]}<ChevronDown size={14} />{:else}<ChevronRight size={14} class="flip" />{/if}
												{row.name}
											</button>
										{:else}
											{row.name}
										{/if}
									</th>
									{@render cells(row.values, row.isGroup)}
									<td class="num sumcol">{sh(row.average)}</td>
									<td class="num sumcol">{sh(row.total)}</td>
								</tr>
							{/if}
						{/each}
					</tbody>
					<tfoot>
						<tr>
							<th class="name">{t('report.total')}</th>
							{@render cells(r.totals, true)}
							<td class="num sumcol">{sh(r.average)}</td>
							<td class="num sumcol">{sh(r.total)}</td>
						</tr>
					</tfoot>
				</table>
			</div>
		{/if}
	</section>
{/snippet}

<div class="head">
	<div>
		<h1>{t('report.title')} <HelpIcon topic="report.screen" /></h1>
		<p class="remind">{t('report.remind')}</p>
	</div>
</div>

{#if problem}<p class="error" role="alert">{problem}</p>{/if}

{#if data}
	<ViewSwitch people={data.people} />
	<div class="tools">
		<div class="seg" role="radiogroup" aria-label={t('report.fact')}>
			<button role="radio" aria-checked={value === 'fact'} class:on={value === 'fact'} onclick={() => (value = 'fact')}>{t('report.fact')}</button>
			<button role="radio" aria-checked={value === 'plan'} class:on={value === 'plan'} onclick={() => (value = 'plan')}>{t('report.plan')}</button>
		</div>
		<div class="seg" role="radiogroup" aria-label={t('report.months')}>
			{#each [6, 12, 24, null] as n (n)}
				<button role="radio" aria-checked={last === n} class:on={last === n} onclick={() => (last = n)}>{n ?? t('report.all')}</button>
			{/each}
		</div>
		<label><input type="checkbox" bind:checked={delta} /> {t('report.delta')}</label>
	</div>

	{#if !months.length}
		<p class="note card">{t('report.empty')}</p>
	{:else}
		{#if ui.view === 'all' && reports.filter((r) => r.rows.length).length > 1}
			<section class="person family" aria-label={t('report.family')}>
				<h2>{t('report.family')}</h2>
				<div class="wrap" bind:this={wraps[reports.length]}>
					<table>
						<thead>
							<tr><th class="name"></th>{#each months as m (m)}<th class="num">{head(m)}</th>{/each}<th class="num sumcol">{t('report.avg')}</th><th class="num sumcol">{t('report.total')}</th></tr>
						</thead>
						<tbody>
							{#each reports as r (r.personId)}
								<tr><th class="name"><span class="dot" style:--c={tint(person(r.personId))}></span> {person(r.personId)?.name}</th>{@render cells(r.totals, false)}<td class="num sumcol">{sh(r.average)}</td><td class="num sumcol">{sh(r.total)}</td></tr>
							{/each}
						</tbody>
						<tfoot>
							<tr><th class="name">{t('report.total')}</th>{@render cells(family, true)}<td class="num sumcol">{sh(avg(family))}</td><td class="num sumcol">{sh(family.reduce((s, v) => s + v, 0))}</td></tr>
						</tfoot>
					</table>
				</div>
			</section>
		{/if}
		{#if ui.view === 'all' && together && reports.filter((r) => r.rows.length).length > 1}{@render table(together, reports.length + 1)}{/if}
		{#each shown as r (r.personId)}{@render table(r, reports.indexOf(r))}{/each}
	{/if}
{/if}

<style>
	.head {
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
	.tools {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px 12px;
		margin-bottom: 12px;
	}
	.tools label {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		font-size: 13px;
		color: var(--muted);
	}
	.seg {
		display: flex;
		gap: 2px;
		padding: 2px;
		border-radius: 10px;
		background: var(--surface-2);
	}
	.seg button {
		min-width: 44px;
		min-height: 34px;
		padding: 0 10px;
		border: none;
		border-radius: 8px;
		background: none;
		color: var(--muted);
		font-size: 14px;
		cursor: pointer;
	}
	.seg button.on {
		background: var(--surface);
		color: var(--text);
		font-weight: 700;
	}
	.person,
	.card {
		margin-bottom: 12px;
		padding: 12px 0 12px 14px;
		border-radius: var(--r);
		background: var(--surface);
		border-inline-start: 4px solid var(--c, transparent);
		padding-inline: 14px 0;
	}
	.card {
		padding-inline-end: 14px;
	}
	h2 {
		display: flex;
		align-items: center;
		gap: 8px;
		margin: 0 0 8px;
		font-size: 18px;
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
		margin: 0;
		font-size: 14px;
		color: var(--muted);
	}
	.wrap {
		overflow-x: auto;
		-webkit-overflow-scrolling: touch;
	}
	table {
		border-collapse: collapse;
		min-width: 100%;
		font-size: 14px;
	}
	th,
	td {
		padding: 5px 8px;
		white-space: nowrap;
		text-align: end;
		font-weight: 400;
	}
	td.num,
	th.num {
		text-align: right;
		min-width: 3.6em;
	}
	thead th {
		font-size: 11px;
		font-weight: 700;
		letter-spacing: 0.03em;
		text-transform: uppercase;
		color: var(--muted);
	}
	/* the names stay while the months scroll */
	.name {
		position: sticky;
		inset-inline-start: 0;
		z-index: 1;
		max-width: 11em;
		overflow: hidden;
		text-overflow: ellipsis;
		text-align: start;
		background: var(--surface);
	}
	.name button {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		max-width: 100%;
		padding: 0;
		border: none;
		background: none;
		color: inherit;
		font-weight: inherit;
		cursor: pointer;
	}
	tbody tr {
		border-top: 1px solid var(--line);
	}
	.group .name,
	.strong {
		font-weight: 700;
	}
	.group .name {
		color: var(--c);
	}
	.child .name {
		padding-inline-start: 26px;
		color: var(--muted);
	}
	.child td {
		color: var(--muted);
	}
	.archived .name {
		font-style: italic;
	}
	td small {
		display: block;
		font-size: 11px;
		font-weight: 400;
	}
	.sumcol {
		background: var(--surface-2);
		font-weight: 600;
	}
	thead .sumcol {
		font-weight: 700;
	}
	tfoot tr {
		border-top: 2px solid var(--line);
	}
	tfoot th,
	tfoot td {
		font-weight: 800;
	}
	.sumcol:last-child {
		padding-inline-end: 14px;
	}
	.error {
		color: var(--down);
	}
</style>
