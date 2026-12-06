<script lang="ts">
	import { page } from '$app/state';
	import { onMount } from 'svelte';
	import Ellipsis from '@lucide/svelte/icons/ellipsis';
	import SlidersHorizontal from '@lucide/svelte/icons/sliders-horizontal';
	import { NAV_ITEMS, loadNav, nav, navItemOf } from './nav.svelte.js';
	import { t } from './i18n.svelte.js';

	/**
	 * The bar at the bottom, under the thumb: the owner's screens as icons, «⋯ Ещё» always the last. «Ещё» rises as a
	 * menu over the bar — the rest of the screens as tiles, the open one lit, the one last opened behind it ringed
	 * (one tap back to it), and a way to set up the bar. A tap anywhere else, Esc or another screen closes it.
	 */
	onMount(loadNav);
	const bar = $derived(nav.bar.map((h) => NAV_ITEMS.find((x) => x.href === h)!).filter(Boolean));
	const rest = $derived(NAV_ITEMS.filter((x) => !nav.bar.includes(x.href)));
	const path = $derived(page.url.pathname);
	const here = $derived(navItemOf(path)?.href ?? null);
	const inMore = $derived(here !== null && !nav.bar.includes(here));

	let menu = $state(false);
	let pop = $state<HTMLElement | null>(null);
	let last = $state<string | null>(null);
	const LAST = 'finances-more-last';
	$effect(() => {
		try {
			if (inMore && here) localStorage.setItem(LAST, here);
			last = localStorage.getItem(LAST);
		} catch {
			/* private mode */
		}
	});
	// the menu goes when another screen opens — not when a screen only rewrites its own address
	let shown = '';
	$effect(() => {
		if (path !== shown) ((shown = path), (menu = false));
	});
	function toggle(e: MouseEvent) {
		menu = !menu;
		// opened from the keyboard: the first tile takes the focus
		if (menu && e.detail === 0) queueMicrotask(() => pop?.querySelector<HTMLElement>('a')?.focus());
	}
</script>

<svelte:window onkeydown={(e) => menu && e.key === 'Escape' && (menu = false)} />

{#if menu}
	<div class="veil" role="presentation" onclick={() => (menu = false)}></div>
	<div class="pop" id="more-menu" role="menu" aria-label={t('nav.more')} bind:this={pop}>
		<div class="tiles">
			{#each rest as m (m.href)}
				<a role="menuitem" href={m.href} class:on={here === m.href} class:recent={last === m.href && here !== m.href} aria-current={here === m.href ? 'page' : undefined} onclick={() => (menu = false)}>
					<span class="ic"><m.icon size={22} strokeWidth={1.9} /></span>
					<span class="lb">{m.label()}</span>
				</a>
			{/each}
		</div>
		<a class="all" role="menuitem" href="/settings#nav" onclick={() => (menu = false)}><SlidersHorizontal size={15} /> {t('nav.setup')}</a>
	</div>
{/if}
<nav class="tabbar" aria-label={t('app.name')}>
	<div class="row" style:grid-template-columns="repeat({bar.length + 1}, minmax(0, 1fr))">
		{#each bar as tab (tab.href)}
			{@const on = here === tab.href && !menu}
			<a class="tab" href={tab.href} class:on aria-current={on ? 'page' : undefined}>
				<tab.icon size={24} strokeWidth={on ? 2.3 : 1.8} />
				<span>{tab.label()}</span>
			</a>
		{/each}
		<button class="tab" class:on={inMore || menu} aria-haspopup="menu" aria-expanded={menu} aria-controls="more-menu" onclick={toggle}>
			<Ellipsis size={24} strokeWidth={inMore || menu ? 2.3 : 1.8} />
			<span>{t('nav.more')}</span>
		</button>
	</div>
</nav>

<style>
	.tabbar {
		position: fixed;
		inset-inline: 0;
		bottom: 0;
		z-index: 10;
		padding: 4px 8px env(safe-area-inset-bottom);
		background: color-mix(in oklab, var(--surface) 88%, transparent);
		-webkit-backdrop-filter: blur(14px);
		backdrop-filter: blur(14px);
		border-top: 1px solid var(--line);
	}
	.row {
		display: grid;
		max-width: 640px;
		margin: 0 auto;
	}
	.tab {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 2px;
		min-width: 0;
		min-height: 50px;
		padding: 0;
		border: none;
		background: none;
		color: var(--muted);
		font: inherit;
		font-size: 11px;
		text-decoration: none;
		cursor: pointer;
	}
	.tab span {
		max-width: 100%;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.tab.on {
		color: var(--text);
		font-weight: 600;
	}
	.veil {
		position: fixed;
		inset: 0;
		/* over a screen's own floating button («+ Расход»), under the sheets */
		z-index: 16;
		background: rgb(0 0 0 / 0.18);
		animation: veil 0.16s ease-out;
	}
	.pop {
		position: fixed;
		inset-inline-end: max(8px, env(safe-area-inset-right));
		bottom: calc(var(--tabbar-h) + env(safe-area-inset-bottom) + 8px);
		z-index: 17;
		box-sizing: border-box;
		width: min(400px, calc(100vw - 16px));
		padding: 8px;
		border: 1px solid var(--line);
		border-radius: 22px;
		background: var(--surface);
		box-shadow: 0 10px 34px rgb(0 0 0 / 0.18);
		transform-origin: 88% 100%;
		animation: rise 0.18s cubic-bezier(0.2, 0.9, 0.3, 1.1);
	}
	:global([dir='rtl']) .pop {
		transform-origin: 12% 100%;
	}
	.tiles {
		display: grid;
		grid-template-columns: repeat(4, minmax(0, 1fr));
		gap: 2px;
	}
	.tiles a {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 6px;
		min-height: 76px;
		padding: 8px 2px 6px;
		border-radius: 14px;
		color: var(--text);
		font-size: 11.5px;
		line-height: 1.15;
		text-align: center;
		text-decoration: none;
	}
	.tiles a:active {
		background: var(--surface-2);
	}
	.ic {
		display: grid;
		place-items: center;
		width: 42px;
		height: 42px;
		border-radius: 13px;
		background: var(--surface-2);
	}
	/* the open screen is lit; the one last opened behind «Ещё» is ringed */
	.tiles a.on .ic {
		background: var(--text);
		color: var(--bg);
	}
	.tiles a.on {
		font-weight: 700;
	}
	.tiles a.recent .ic {
		box-shadow: inset 0 0 0 2px var(--accent);
	}
	.lb {
		overflow-wrap: anywhere;
	}
	.all {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 6px;
		min-height: 40px;
		margin-top: 4px;
		border-top: 1px solid var(--line);
		color: var(--muted);
		font-size: 13px;
		text-decoration: none;
	}
	.tiles a:focus-visible,
	.all:focus-visible,
	.tab:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: -2px;
	}
	@keyframes rise {
		from {
			opacity: 0;
			transform: translateY(14px) scale(0.94);
		}
	}
	@keyframes veil {
		from {
			opacity: 0;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.pop,
		.veil {
			animation: none;
		}
	}
</style>
