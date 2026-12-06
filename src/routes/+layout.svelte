<script lang="ts">
	import { page } from '$app/state';
	import Scale from '@lucide/svelte/icons/scale';
	import Settings from '@lucide/svelte/icons/settings';
	import LayoutList from '@lucide/svelte/icons/layout-list';
	import ChartColumn from '@lucide/svelte/icons/chart-column';
	import PiggyBank from '@lucide/svelte/icons/piggy-bank';
	import Plane from '@lucide/svelte/icons/plane';
	import NotebookPen from '@lucide/svelte/icons/notebook-pen';
	import DiaryCompose from '#lib/DiaryCompose.svelte';
	import { onMount } from 'svelte';
	import { i18n, t } from '#lib/i18n.svelte.js';
	import { ui } from '#lib/ui.svelte.js';

	let { children } = $props();
	// «this month» depends on the day the family's month starts: it is known before any screen opens
	onMount(() => ui.init());
	// a link of the diary leads to its month: «/categories?m=2026-11» opens the screen at that month
	$effect(() => {
		const m = page.url.searchParams.get('m');
		if (ui.ready && m && /^\d{4}-(0[1-9]|1[0-2])$/.test(m)) ui.month = m;
	});
	const tabs = $derived([
		// owner 5.12.2026: «дневник на первом месте»
		{ href: '/diary', label: t('nav.diary'), icon: NotebookPen, on: page.url.pathname.startsWith('/diary') },
		{ href: '/', label: t('nav.balance'), icon: Scale, on: page.url.pathname === '/' },
		{ href: '/categories', label: t('nav.frame'), icon: LayoutList, on: page.url.pathname.startsWith('/categories') },
		{ href: '/future', label: t('nav.future'), icon: PiggyBank, on: page.url.pathname.startsWith('/future') },
		{ href: '/trips', label: t('nav.trips'), icon: Plane, on: page.url.pathname.startsWith('/trips') },
		{ href: '/report', label: t('nav.report'), icon: ChartColumn, on: page.url.pathname.startsWith('/report') },
		{ href: '/settings', label: t('nav.settings'), icon: Settings, on: page.url.pathname.startsWith('/settings') }
	]);
</script>

<div class="app">
	<header class="top">
		<a class="brand" href="/diary">{t('app.name')}</a>
		<nav aria-label={t('app.name')}>
			{#each tabs as tab (tab.href)}
				<a href={tab.href} class:on={tab.on} aria-label={tab.label} title={tab.label} aria-current={tab.on ? 'page' : undefined}><tab.icon size={18} /><span>{tab.label}</span></a>
			{/each}
		</nav>
		<div class="lang" role="radiogroup" aria-label={t('settings.lang')}>
			<button role="radio" aria-checked={i18n.lang === 'ru'} class:on={i18n.lang === 'ru'} onclick={() => i18n.set('ru')}>RU</button>
			<button role="radio" aria-checked={i18n.lang === 'he'} class:on={i18n.lang === 'he'} onclick={() => i18n.set('he')}>עב</button>
		</div>
	</header>
	<main>{#if ui.ready}{@render children()}{/if}</main>
	<!-- one composer of the diary for every screen: an expense's «⋯», a future expense, the diary itself -->
	<DiaryCompose />
</div>

<style>
	:global(:root) {
		--bg: #f5f6f8;
		--surface: #ffffff;
		--surface-2: #eef0f3;
		--text: #16181d;
		--muted: #646b78;
		--line: #d9dce2;
		--accent: #16181d;
		--accent-text: #ffffff;
		--up: #15803d;
		--down: #c2331f;
		--r: 12px;
		color-scheme: light;
	}
	@media (prefers-color-scheme: dark) {
		:global(:root) {
			--bg: #121316;
			--surface: #1c1e23;
			--surface-2: #262930;
			--text: #f1f2f5;
			--muted: #9aa1ad;
			--line: #353944;
			--accent: #f1f2f5;
			--accent-text: #121316;
			--up: #4cc77a;
			--down: #ff7a66;
			color-scheme: dark;
		}
	}
	:global(html, body) {
		margin: 0;
		background: var(--bg);
		color: var(--text);
		font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Arial Hebrew', Arial, sans-serif;
		font-size: 16px;
		-webkit-text-size-adjust: 100%;
	}
	:global(button, input, select, textarea) {
		font: inherit;
		color: inherit;
	}
	/* amounts read left to right in both languages */
	:global(.num) {
		direction: ltr;
		unicode-bidi: isolate;
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
	}
	/*
	 * A name in the other language — Hebrew on the Russian screen, Russian on the Hebrew one (the owner: «чёткое
	 * выравнивание букв и цифр»): it reads in its own direction, cut at its own end, but stands at the edge of its
	 * column like every other name there.
	 */
	:global(.bidi) {
		unicode-bidi: plaintext;
		text-align: match-parent;
	}
	/* a field does not take its parent's edge by itself: the screen's language gives it */
	:global(html:not([dir='rtl']) input[dir='auto']) {
		text-align: left;
	}
	:global(html[dir='rtl'] input[dir='auto']) {
		text-align: right;
	}
	/* a section folded to its heading (lib/fold.ts): the arrow at the heading's start, the rest out of sight */
	:global(.foldbtn) {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		flex: none;
		width: 26px;
		height: 26px;
		margin-inline: -4px 2px;
		padding: 0;
		border: none;
		border-radius: 6px;
		background: none;
		color: var(--muted);
		vertical-align: middle;
		cursor: pointer;
	}
	:global(.foldbtn svg) {
		transition: transform 0.15s;
	}
	:global([data-folded] > :first-child .foldbtn svg) {
		transform: rotate(-90deg);
	}
	:global([dir='rtl'] [data-folded] > :first-child .foldbtn svg) {
		transform: rotate(90deg);
	}
	:global([data-folded] > :not(:first-child)) {
		display: none !important;
	}
	:global([data-folded] > :first-child) {
		margin-bottom: 0;
	}
	/* a folded heading keeps its name and its sum; a switch of what the section shows goes with the section */
	:global([data-folded] > header .seg) {
		display: none !important;
	}
	/* a note with a little formatting (lib/rich.ts) */
	:global(.rich mark) {
		padding: 0 2px;
		border-radius: 3px;
		background: #ffe66d;
		color: #1d1c16;
	}
	:global(.rich ul, .rich ol) {
		margin: 4px 0;
		padding-inline-start: 22px;
	}
	:global(.rich p) {
		margin: 0;
	}
	:global(.up) {
		color: var(--up);
	}
	:global(.down) {
		color: var(--down);
	}
	.app {
		max-width: 1180px;
		margin: 0 auto;
		padding: env(safe-area-inset-top) 12px calc(env(safe-area-inset-bottom) + 24px);
	}
	.top {
		display: flex;
		align-items: center;
		gap: 12px;
		min-height: 52px;
	}
	.brand {
		font-weight: 800;
		font-size: 18px;
		color: var(--text);
		text-decoration: none;
	}
	nav {
		display: flex;
		gap: 4px;
		flex: 1;
		min-width: 0;
	}
	nav a {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-height: 36px;
		padding: 0 10px;
		border-radius: 10px;
		color: var(--muted);
		text-decoration: none;
		font-size: 14px;
	}
	nav a.on {
		background: var(--surface);
		color: var(--text);
		font-weight: 600;
	}
	.lang {
		display: flex;
		gap: 2px;
		padding: 2px;
		border-radius: 10px;
		background: var(--surface-2);
	}
	.lang button {
		min-width: 38px;
		min-height: 32px;
		border: none;
		border-radius: 8px;
		background: none;
		color: var(--muted);
		font-size: 13px;
		font-weight: 600;
		cursor: pointer;
	}
	.lang button.on {
		background: var(--surface);
		color: var(--text);
	}
	/* a phone: the tabs are icons, and the app's name gives them its place — the screen's title says where we are */
	@media (max-width: 560px) {
		nav a span {
			display: none;
		}
		.brand {
			display: none;
		}
		nav {
			justify-content: space-between;
		}
		nav a {
			min-width: 36px;
			padding: 0 6px;
			justify-content: center;
		}
		.top {
			gap: 6px;
		}
		/* six tabs take the whole row: the language is chosen in the settings */
		.lang {
			display: none;
		}
	}
</style>
