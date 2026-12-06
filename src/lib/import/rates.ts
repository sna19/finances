/**
 * The Bank of Israel's representative rate («שער יציג»), as invest-journal reads it (its market/boi.ts): SDMX, CSV,
 * open, no key, Israeli business days only. A foreign charge is counted in shekels at the rate of its day of charge;
 * on a day without a rate (a weekend, a holiday) — the last one before it.
 */
export const boiUrl = (currency: string, from: string, to: string) =>
	`https://edge.boi.gov.il/FusionEdgeServer/sdmx/v2/data/dataflow/BOI.STATISTICS/EXR/1.0/RER_${currency}_ILS?startperiod=${from}&endperiod=${to}&format=csv`;

/** The CSV to rows; the columns are found by name, not by place; a rate outside 0.1–10 shekels is no rate */
export function parseBoi(csv: string): { date: string; rate: number }[] {
	const lines = csv.replace(/\r/g, '').split('\n').filter(Boolean);
	if (!lines.length) return [];
	const head = lines[0].split(',');
	const [iDate, iVal] = [head.indexOf('TIME_PERIOD'), head.indexOf('OBS_VALUE')];
	if (iDate < 0 || iVal < 0) return [];
	return lines
		.slice(1)
		.map((l) => l.split(','))
		.map((c) => ({ date: c[iDate], rate: Number(c[iVal]) }))
		.filter((r) => /^\d{4}-\d{2}-\d{2}$/.test(r.date) && Number.isFinite(r.rate) && r.rate > 0.1 && r.rate < 10);
}

/** The rate of a day from rates by day: that day's, or the last one before it within a week */
export function rateOn(rates: { date: string; rate: number }[], date: string): number | null {
	let best: { date: string; rate: number } | null = null;
	for (const r of rates) if (r.date <= date && (!best || r.date > best.date)) best = r;
	if (!best) return null;
	const gap = (Date.parse(date) - Date.parse(best.date)) / 864e5;
	return gap <= 7 ? best.rate : null;
}
