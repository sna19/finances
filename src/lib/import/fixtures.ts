import { strToU8, zipSync } from 'fflate';

/**
 * Statements made up for the tests (never the family's: invented merchants, sums and cards), in the three layouts the
 * issuers write: A — a line per row with the card and the day of charge in it; B — the card and the day in the
 * sheet's head, sums as text with the currency; C — the elements prefixed with «x:», absolute paths, Excel's days.
 */
type Cell = string | number | null;

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const col = (i: number) => String.fromCharCode(65 + i);

export function xlsxOf(sheets: { name: string; rows: Cell[][] }[], opts: { prefixed?: boolean } = {}): Uint8Array {
	const x = opts.prefixed ? 'x:' : '';
	const strings: string[] = [];
	const sid = (s: string) => (strings.includes(s) ? strings.indexOf(s) : strings.push(s) - 1);
	const parts: Record<string, Uint8Array> = {};
	const ns = 'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"' + (opts.prefixed ? ' xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main"' : '');
	sheets.forEach((s, i) => {
		const rows = s.rows
			.map((r, ri) => `<${x}row r="${ri + 1}">${r.map((v, ci) => (v === null ? '' : typeof v === 'number' ? `<${x}c r="${col(ci)}${ri + 1}"><${x}v>${v}</${x}v></${x}c>` : `<${x}c r="${col(ci)}${ri + 1}" t="s"><${x}v>${sid(v)}</${x}v></${x}c>`)).join('')}</${x}row>`)
			.join('');
		parts[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(`<?xml version="1.0"?><${x}worksheet ${ns}><${x}sheetData>${rows}</${x}sheetData></${x}worksheet>`);
	});
	const target = (i: number) => (opts.prefixed ? `/xl/worksheets/sheet${i + 1}.xml` : `worksheets/sheet${i + 1}.xml`);
	parts['xl/workbook.xml'] = strToU8(`<?xml version="1.0"?><${x}workbook ${ns}><${x}sheets>${sheets.map((s, i) => `<${x}sheet name="${esc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</${x}sheets></${x}workbook>`);
	parts['xl/_rels/workbook.xml.rels'] = strToU8(`<?xml version="1.0"?><Relationships>${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Target="${target(i)}"/>`).join('')}</Relationships>`);
	parts['xl/sharedStrings.xml'] = strToU8(`<?xml version="1.0"?><${x}sst>${strings.map((s) => `<${x}si><${x}t>${esc(s)}</${x}t></${x}si>`).join('')}</${x}sst>`);
	return zipSync(parts);
}

/** Layout A: one card, the day of charge in every row, an issuer's category, a part of a deal, a cancelled purchase */
export const statementA = (charged = '10-12-2026') =>
	xlsxOf([
		{
			name: 'עסקאות במועד החיוב',
			rows: [
				['כל המשתמשים (1)'],
				['1111-מועדון דוגמה'],
				['12/2026'],
				['תאריך עסקה', 'שם בית העסק', 'קטגוריה', '4 ספרות אחרונות של כרטיס האשראי', 'סוג עסקה', 'סכום חיוב', 'מטבע חיוב', 'סכום עסקה מקורי', 'מטבע עסקה מקורי', 'תאריך חיוב', 'הערות'],
				['30-08-2026', 'רהיטי בדיה', 'ריהוט', '1111', 'תשלומים', 200, '₪', 1000, '₪', charged, 'תשלום 4 מתוך 5'],
				['12-11-2026', 'סופר דוגמה', 'מזון', '1111', 'רגילה', 312.4, '₪', 312.4, '₪', charged, null],
				['14-11-2026', 'חנות ניסיון', 'שונות', '1111', 'רגילה', 80, '₪', 80, '₪', charged, null],
				['20-11-2026', 'חנות ניסיון', 'שונות', '1111', 'רגילה', -80, '₪', 80, '₪', charged, 'ביטול עסקה'],
				['21-11-2026', 'MYCARD', 'מוצרים', '1111', 'רגילה', 50, '₪', 50, '₪', charged, 'טעינה לילד'],
				[],
				['סך הכל'],
				['562.4₪']
			]
		}
	]);

/** Layout B: the card and the day in the head, sums as text, a sheet in dollars and one charged on its own day */
export const statementB = (card = '2222', day = '10/12/2026', part = 3) =>
	xlsxOf([
		{
			name: 'חיובים בשקלים',
			rows: [
				[`תאריך החיוב : ${day}`],
				[`כרטיס : ${card}`],
				['סה"כ חיובים בשקלים : 1531.00'],
				[],
				['תאריך עסקה', 'שם העסק', 'סכום עסקה', 'סכום חיוב', 'פירוט', null],
				['20/09/2026', 'רהיטי בדיה', '1200.00 ₪', '200.00 ₪', `${part} מ - 6\n(סכום העיסקה 1200 שח)`, null],
				['13/11/2026', 'מכולת השכונה 12', '61.00 ₪', '61.00 ₪', null, null],
				['15/11/2026', 'PAYPAL *STREAMFLIX', '45.00 ₪', '45.00 ₪', null, 'Other'],
				['29/11/2026', 'העברה ב BIT בנ', '200.00 ₪', '200.00 ₪', 'דני', null],
				['30/11/2026', 'סופר דוגמה', '1025.00 ₪', '1025.00 ₪', null, null],
				['01/12/2026', 'דמי כרטיס', '-0.02 ₪', '0.00 ₪', null, null]
			]
		},
		{
			name: 'חיובים בדולר',
			rows: [[`תאריך החיוב : ${day}`], [`כרטיס : ${card}`], ['סה"כ חיובים בדולר : 10.00'], [], ['תאריך עסקה', 'שם העסק', 'סכום עסקה', 'סכום חיוב', 'פירוט'], ['21/11/2026', 'CLOUDY', '10.00 $', '10.00 $', null]]
		},
		{
			name: 'חיובים שלא במועד מט"ח בשקלים',
			rows: [[`כרטיס : ${card}`], ['סה"כ חיובים שלא במועד מט"ח בשקלים : 33.30'], [], ['תאריך עסקה', 'תאריך החיוב', 'שם העסק', 'סכום עסקה', 'סכום חיוב', 'פירוט'], ['29/11/2026', '30/11/2026', 'Audible*X9Y8Z7', '9.00 $', '33.30 ₪', null]]
		}
	]);

/** Layout C: prefixed elements, absolute paths, the card and the day in phrases, Excel's days, standing orders */
export const statementC = () =>
	xlsxOf(
		[
			{
				name: 'חשבון דוגמה',
				rows: [
					['פירוט עסקאות לחשבון דוגמה לכרטיס ויזה המסתיים ב-3333'],
					[],
					['עסקאות לחיוב ב-10/12/2026: 1,450.00 ₪'],
					['תאריך עסקה', 'שם בית עסק', 'סכום עסקה', 'סכום חיוב', 'סוג עסקה', 'ענף', 'הערות'],
					[46353, 'חשמל דוגמה', 350, 350, 'הוראת קבע', 'מוסדות', null],
					[46352, 'ביטוח בדיה', 100, 100, 'הוראת קבע', 'ביטוח ופיננסים', null],
					[46342, 'מכולת השכונה 7', 1000, 1000, 'רגילה', 'מזון', null],
					[],
					['את המידע המלא על כל עסקה אפשר למצוא באתר']
				]
			}
		],
		{ prefixed: true }
	);
