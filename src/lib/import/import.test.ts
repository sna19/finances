import { describe, expect, it } from 'vitest';
import { readXlsx, tableOf, excelDate } from './xlsx.js';
import { isUnread, readDate, readMoney, readPart, readSheet, type Sheet } from './statement.js';
import { cleanName, fingerprints, merchantKey, samePrefix } from './keys.js';
import { matchRule, type Rule } from './rules.js';
import { parseBoi, rateOn } from './rates.js';
import { statementA, statementB, statementC, xlsxOf } from './fixtures.js';

const sheets = (data: Uint8Array) => readXlsx(data).map(tableOf).map((t) => readSheet(t));
const read = (data: Uint8Array) => sheets(data).filter((s): s is Sheet => !isUnread(s));

describe('reading the values', () => {
	it('days, sums with currencies, parts of a deal', () => {
		expect(readDate('10/12/2026')).toBe('2026-12-10');
		expect(readDate('30-08-2026')).toBe('2026-08-30');
		expect(readDate(46356)).toBe('2026-11-30');
		expect(readDate('31/13/2026')).toBeNull();
		expect(excelDate(5)).toBeNull();
		expect(readMoney('4858.00 ₪')).toEqual({ value: 485800, currency: 'ILS' });
		expect(readMoney('10.00 $')).toEqual({ value: 1000, currency: 'USD' });
		expect(readMoney('1,648.27')).toEqual({ value: 164827, currency: null });
		expect(readMoney('-0.02 ₪')).toEqual({ value: -2, currency: 'ILS' });
		expect(readMoney(218.36)).toEqual({ value: 21836, currency: null });
		expect(readPart('5 מ - 10\n(סכום העיסקה 4100 שח)')).toEqual({ n: 5, of: 10, total: 410000 });
		expect(readPart('תשלום 4 מתוך 5')).toEqual({ n: 4, of: 5, total: null });
		expect(readPart('7 מ - 5')).toBeNull();
	});
});

describe('the three layouts', () => {
	it('A: the card and the day of charge in each row, the total under the table', () => {
		const [s] = read(statementA());
		expect(s).toMatchObject({ card: '1111', total: 56240, totalCurrency: 'ILS' });
		expect(s.lines).toHaveLength(5);
		expect(s.lines[0]).toMatchObject({ card: '1111', date: '2026-08-30', charged: '2026-12-10', kind: 'parts', amount: 20000, part: { n: 4, of: 5, total: 100000 }, branch: 'ריהוט' });
		expect(s.lines[3]).toMatchObject({ kind: 'refund', amount: -8000, note: 'ביטול עסקה' });
		expect(s.lines.reduce((n, l) => n + l.amount, 0)).toBe(s.total);
	});

	it('B: the head gives the card and the day; dollars stay dollars; a sheet charged on its own day', () => {
		const [ils, usd, own] = read(statementB());
		expect(ils).toMatchObject({ card: '2222', charged: '2026-12-10', total: 153100, totalCurrency: 'ILS' });
		expect(ils.lines.reduce((n, l) => n + l.amount, 0)).toBe(153100);
		expect(ils.lines[0]).toMatchObject({ kind: 'parts', part: { n: 3, of: 6, total: 120000 }, note: '' });
		expect(ils.lines[3]).toMatchObject({ merchant: 'העברה ב BIT בנ', note: 'דני' });
		expect(ils.lines.at(-1)).toMatchObject({ amount: 0 });
		expect(usd).toMatchObject({ totalCurrency: 'USD', total: 1000 });
		expect(usd.lines[0]).toMatchObject({ currency: 'USD', amount: 1000, card: '2222', charged: '2026-12-10' });
		expect(own.lines[0]).toMatchObject({ charged: '2026-11-30', currency: 'ILS', amount: 3330, deal: 900, dealCurrency: 'USD' });
	});

	it('C: a file with prefixed elements and absolute paths, days as Excel numbers, standing orders', () => {
		const [s] = read(statementC());
		expect(s).toMatchObject({ card: '3333', charged: '2026-12-10', total: 145000 });
		expect(s.lines.map((l) => [l.date, l.kind, l.amount, l.branch])).toEqual([
			['2026-11-27', 'standing', 35000, 'מוסדות'],
			['2026-11-26', 'standing', 10000, 'ביטוח ופיננסים'],
			['2026-11-16', 'regular', 100000, 'מזון']
		]);
	});

	it('a table whose headings are not known is left for the wizard, and read by the format given', () => {
		const odd = xlsxOf([{ name: 'S', rows: [['Когда', 'Где', 'Сколько'], ['01/11/2026', 'Лавка', 12]] }]);
		const [u] = sheets(odd);
		expect(isUnread(u)).toBe(true);
		const t = readXlsx(odd).map(tableOf)[0];
		const s = readSheet(t, (sig) => (sig === 'Когда|Где|Сколько' ? { head: 0, map: { date: 0, merchant: 1, amount: 2 } } : null));
		expect(isUnread(s)).toBe(false);
		expect((s as Sheet).lines[0]).toMatchObject({ date: '2026-11-01', merchant: 'Лавка', amount: 1200 });
	});
});

describe('keys', () => {
	it('a merchant\'s name cleaned: go-betweens unfolded, codes and branches dropped', () => {
		expect(cleanName('PAYPAL *STREAMFLIX')).toBe('paypal · streamflix');
		expect(cleanName('Audible*X9Y8Z7')).toBe('audible');
		expect(cleanName('CANVA* I05080-')).toBe('canva');
		expect(cleanName('מכולת השכונה 12')).toBe('מכולת השכונה');
		expect(cleanName('חברה לדוגמה בע"מ')).toBe('חברה לדוגמה');
		expect(cleanName('אי.אם.פי.אם נס')).toBe('אי אם פי אם נס');
	});
	it('money passed or loaded keeps its note in the key; a cancellation does not', () => {
		expect(merchantKey({ merchant: 'העברה ב BIT בנ', note: 'דני' })).toBe('העברה ב bit בנ · דני');
		expect(merchantKey({ merchant: 'MYCARD', note: 'טעינה לילד' })).toBe('mycard · טעינה לילד');
		expect(merchantKey({ merchant: 'חנות ניסיון', note: 'ביטול עסקה' })).toBe('חנות ניסיון');
	});
	it('equal lines are two, by their number among the equal', () => {
		const l = read(statementA())[0].lines[1];
		const [a, b] = fingerprints([l, { ...l }]);
		expect(a).not.toBe(b);
		expect(fingerprints([l])[0]).toBe(a);
	});
	it('names cut differently by two issuers', () => {
		expect(samePrefix('מכולת השכונה', 'מכולת השכ')).toBe(true);
		expect(samePrefix('סופר', 'סופר דוגמה')).toBe(false);
	});
});

describe('rules', () => {
	const r = (id: number, key: string, value: number | null, card: string | null = null, ask = false): Rule<number> => ({ id, key, card, value, ask });
	it('the card\'s rule first, then the exact key, then a key that begins the same', () => {
		const rules = [r(1, 'סופר דוגמה', 10), r(2, 'סופר דוגמה', 20, '2222'), r(3, 'מכולת השכונה', 30)];
		expect(matchRule(rules, 'סופר דוגמה', '2222')).toMatchObject({ kind: 'rule', how: 'card', rule: { id: 2 } });
		expect(matchRule(rules, 'סופר דוגמה', '1111')).toMatchObject({ kind: 'rule', how: 'exact', rule: { id: 1 } });
		expect(matchRule(rules, 'מכולת השכ', '1111')).toMatchObject({ kind: 'rule', how: 'prefix', rule: { id: 3 } });
		expect(matchRule(rules, 'אחר לגמרי', null)).toEqual({ kind: 'none', rule: null });
	});
	it('two rules answering differently on one level are a conflict; «ask always» answers with a hint', () => {
		expect(matchRule([r(1, 'מכולת השכונה', 1), r(2, 'מכולת השכונה הגדולה', 2)], 'מכולת השכונה ה', null)).toMatchObject({ kind: 'conflict' });
		expect(matchRule([r(1, 'מרקט', 5, null, true)], 'מרקט', null)).toMatchObject({ kind: 'ask', rule: { value: 5 } });
	});
	it('a rule with only a note does not answer, but goes with the answer', () => {
		expect(matchRule([r(1, 'סופר דוגמה', null)], 'סופר דוגמה', null)).toMatchObject({ kind: 'none', rule: { id: 1 } });
	});
});

describe('the Bank of Israel rate', () => {
	it('read from its CSV; a day without a rate takes the last one before it', () => {
		const rates = parseBoi('SERIES_CODE,TIME_PERIOD,OBS_VALUE\nRER_USD_ILS,2026-11-27,3.70\nRER_USD_ILS,2026-11-30,3.75\nX,bad,0\n');
		expect(rates).toEqual([{ date: '2026-11-27', rate: 3.7 }, { date: '2026-11-30', rate: 3.75 }]);
		expect(rateOn(rates, '2026-11-29')).toBe(3.7);
		expect(rateOn(rates, '2026-12-20')).toBeNull();
	});
});
