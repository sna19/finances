import type { Line } from './statement.js';

/**
 * The keys a statement's line is compared by (the spec, «Четыре ключа сравнения»): four questions, four keys, and
 * none of them holds on the exact sum — even a standing order's sum changes.
 *  - the merchant's key — which category: the cleaned name (and the card, when a rule says so);
 *  - the fingerprint — is it written already: everything the line says, its number among equal lines included;
 *  - the repetition — is it the same monthly payment: the card and the cleaned name;
 *  - the part — is it the expected payment of a deal paid in parts: the card, the name, the deal's sum, «n of N».
 */

/** go-betweens whose own name says nothing: the merchant stands after their «*» */
const BETWEEN = /^(paypal|pp|sq|sumup|google|apple|amzn|amazon)$/;
/** money passed or loaded: the note says to whom or for what, and it belongs to the key */
const PASSED = /\bbit\b|(?:^|\s)ביט(?:\s|$)|paybox|פייבוקס|pepper\s*pay|העברה|הפקדה|טעינה|top\s*up/i;

/**
 * The merchant's cleaned name, in order: lower case, no quotes; a go-between unfolded («PAYPAL *NY TIMES» → «paypal ·
 * ny times»); an order's code after «*» dropped («Audible*8R1XZ2843» → «audible»); a branch's or a till's number and
 * «בע"מ», «LTD» dropped from the end; punctuation to spaces.
 */
export function cleanName(name: string): string {
	let s = name.toLowerCase().replace(/["'`״׳]/g, '').replace(/\s+/g, ' ').trim();
	const star = /^([^*]*?)\s*\*\s*(.*)$/.exec(s);
	if (star) {
		const [head, tail] = [star[1].trim(), star[2].trim()];
		if (BETWEEN.test(head) && tail) s = `${head} · ${tail}`;
		else if (!tail || /\d/.test(tail.split(' ')[0]) || tail.length < 3) s = head;
		else s = `${head} ${tail}`;
	}
	s = s
		.replace(/[.,/\\_()#:;!?+&|-]/g, ' ')
		.replace(/\s+/g, ' ')
		.trim();
	for (let was = ''; was !== s; ) {
		was = s;
		s = s.replace(/\s+(בעמ|בע\s*מ|ltd|inc|llc|gmbh|בעמ\s*\d*)$/, '').replace(/\s+\d+$/, '');
	}
	return s.replace(/·\s*$/, '').trim() || name.trim().toLowerCase();
}

/** The merchant's key: the cleaned name; for money passed or loaded — with the note (to whom, for what) */
export function merchantKey(l: Pick<Line, 'merchant' | 'note'>): string {
	const name = cleanName(l.merchant);
	const note = l.note.trim();
	if (note && (PASSED.test(l.merchant) || PASSED.test(note))) return `${name} · ${cleanName(note)}`;
	return name;
}

/** The repetition's key: the same merchant on the same card */
export const repeatKey = (card: string | null, key: string) => `${card ?? ''}|${key}`;

/** The part's key: the deal paid in parts, whichever of its payments this is */
export const partKey = (card: string | null, key: string, total: number | null, of: number) => `${card ?? ''}|${key}|${total ?? ''}|${of}`;

/**
 * The fingerprints of a statement's lines: everything a line says — the card, the purchase's day, the day of charge,
 * the name, the sum, the payment's number — and its number among the lines that say all the same (two equal
 * purchases on one day are two). A monthly payment charged in another month is never the same line.
 */
export function fingerprints(lines: Line[]): string[] {
	const seen = new Map<string, number>();
	return lines.map((l) => {
		const base = [l.card ?? '', l.date, l.charged ?? '', cleanName(l.merchant), l.amount, l.currency, l.part ? `${l.part.n}/${l.part.of}` : ''].join('|');
		const n = (seen.get(base) ?? 0) + 1;
		seen.set(base, n);
		return `${base}|${n}`;
	});
}

/**
 * Whether two cleaned names are one merchant cut differently by two issuers: one begins with the other, and what
 * they share is at least `min` letters long.
 */
export function samePrefix(a: string, b: string, min = 6): boolean {
	const [short, long] = a.length <= b.length ? [a, b] : [b, a];
	return short.length >= min && long.startsWith(short);
}
