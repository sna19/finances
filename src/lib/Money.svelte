<script lang="ts">
	import { i18n } from './i18n.svelte.js';

	/**
	 * An amount as the eye reads it (owner 1.12.2026: «множество цифр, всё пересекается»): the shekels carry the
	 * weight, the agorot stand smaller and paler beside them, the sign is a true minus. Always left to right, in
	 * figures of one width, so a column of them lines up on the decimal point in Russian and in Hebrew alike.
	 */
	interface Props {
		/** agorot; null — nothing entered */
		value: number | null | undefined;
		/** a plus before a gain */
		sign?: boolean;
		/** green above zero, red below */
		tone?: boolean;
		/** always — two places (a column); auto — none for whole shekels; none — rounded to shekels */
		cents?: 'always' | 'auto' | 'none';
	}
	let { value, sign = false, tone = false, cents = 'always' }: Props = $props();
	const parts = $derived.by(() => {
		if (value === null || value === undefined) return null;
		const v = cents === 'none' ? Math.round(value / 100) * 100 : value;
		const abs = Math.abs(v);
		const whole = new Intl.NumberFormat(i18n.locale, { maximumFractionDigits: 0 }).format(Math.floor(abs / 100));
		const frac = cents === 'none' || (cents === 'auto' && abs % 100 === 0) ? '' : String(abs % 100).padStart(2, '0');
		const point = new Intl.NumberFormat(i18n.locale, { minimumFractionDigits: 1 }).format(0.1).replace(/\d/g, '');
		return { minus: v < 0, plus: sign && v > 0, whole, frac, point, v };
	});
</script>

{#if parts}<span class="money num" class:up={tone && parts.v > 0} class:down={tone && parts.v < 0}>{parts.minus ? '−' : parts.plus ? '+' : ''}{parts.whole}{#if parts.frac}<small>{parts.point}{parts.frac}</small>{/if}</span>{:else}<span class="money none">—</span>{/if}

<style>
	.money {
		font-variant-numeric: tabular-nums;
	}
	small {
		font-size: 0.74em;
		font-weight: 500;
		opacity: 0.62;
	}
	.none {
		color: var(--muted);
	}
</style>
