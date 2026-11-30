/**
 * Money is kept in agorot (whole numbers). An amount is typed as in the spreadsheet — a number or a sum of
 * several («1115.27+1124.07», «(5.9*3.2)+43.9», a comma for a dot) — and the typed text is kept beside its value.
 */

/** The value of a typed amount in agorot, or null when it is not arithmetic. An empty text is null too. */
export function evalAmount(text: string | null | undefined): number | null {
	const src = (text ?? '').replace(/[\s₪]/g, '').replace(/^=/, '').replace(/,/g, '.').replace(/[−–]/g, '-').replace(/[×x]/gi, '*');
	if (!src) return null;
	let i = 0;
	const peek = () => src[i];
	function number(): number {
		const m = /^\d+(\.\d*)?|^\.\d+/.exec(src.slice(i));
		if (!m) throw new Error('number');
		i += m[0].length;
		return Number(m[0]);
	}
	function factor(): number {
		if (peek() === '-') return i++, -factor();
		if (peek() === '+') return i++, factor();
		if (peek() === '(') {
			i++;
			const v = sum();
			if (peek() !== ')') throw new Error(')');
			i++;
			return v;
		}
		return number();
	}
	function product(): number {
		let v = factor();
		while (peek() === '*' || peek() === '/') {
			const op = src[i++];
			const r = factor();
			v = op === '*' ? v * r : v / r;
		}
		return v;
	}
	function sum(): number {
		let v = product();
		while (peek() === '+' || peek() === '-') {
			const op = src[i++];
			const r = product();
			v = op === '+' ? v + r : v - r;
		}
		return v;
	}
	try {
		const v = sum();
		if (i !== src.length || !Number.isFinite(v) || Math.abs(v) > 1e10) return null;
		return Math.round(v * 100);
	} catch {
		return null;
	}
}

/** Whether a typed amount is more than one plain number — then the breakdown is worth showing */
export const isSum = (text: string | null | undefined) => /[+*/()]|\d\s*-/.test((text ?? '').replace(/^\s*[-−]/, ''));

/** 1234567 → «12 345,67» in the reader's language; whole shekels lose the agorot */
export function fmt(agorot: number | null | undefined, locale = 'ru-RU', opts: { sign?: boolean; cents?: boolean } = {}): string {
	if (agorot === null || agorot === undefined) return '';
	const whole = agorot % 100 === 0;
	const s = new Intl.NumberFormat(locale, { minimumFractionDigits: opts.cents || !whole ? 2 : 0, maximumFractionDigits: 2 }).format(Math.abs(agorot) / 100);
	return (agorot < 0 ? '−' : opts.sign && agorot > 0 ? '+' : '') + s;
}

export const isMonth = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(v);
export function addMonths(m: string, n: number): string {
	const [y, mo] = m.split('-').map(Number);
	const d = new Date(Date.UTC(y, mo - 1 + n, 1));
	return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}
export const thisMonth = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
