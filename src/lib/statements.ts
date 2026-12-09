/**
 * The month's statements as the screen sees them (6.12.2026, the month's end; the spec «Финансы — конец месяца»):
 * the files read, a line for each card, and every line of the statements in the part of the preview it stands in.
 * Nothing is in the month until «Записать».
 */

/**
 * Where a line stands:
 *  - month — goes into the month, its category known;
 *  - repeat — the same, a monthly payment (a standing order, or the same merchant on the card a month before);
 *  - decide — its merchant is new, or is asked about every time: one answer for the merchant;
 *  - conflict — not certain: a possible double, two rules, a standing order charged twice, a part not expected, no rate;
 *  - other — charged outside the month's period: another month, or skip;
 *  - card — its card is not known yet: whose it is is asked once;
 *  - known — written already by another month's import;
 *  - zero — charged nothing;
 *  - skipped — the owner skipped it;
 *  - written — in the month's journal.
 */
export type Part = 'month' | 'repeat' | 'decide' | 'conflict' | 'other' | 'card' | 'known' | 'zero' | 'skipped' | 'written';
export const OPEN_PARTS: Part[] = ['card', 'conflict', 'decide', 'other'];

export type Conflict =
	| { kind: 'dup'; expense: { id: number; month: string; date: string; amount: number; note: string | null; categoryId: number } }
	| { kind: 'rules'; categories: number[] }
	| { kind: 'twice' }
	| { kind: 'part'; expected: number }
	| { kind: 'rate' };

export interface Future {
	month: string;
	n: number;
	amount: number;
}

export interface Row {
	id: number;
	file: string;
	card: string | null;
	date: string;
	charged: string | null;
	merchant: string;
	key: string;
	note: string;
	/** in agorot; null — a foreign charge without a rate yet */
	amount: number | null;
	/** a foreign charge: its sum in hundredths of its currency and the rate */
	orig: { amount: number; currency: string; rate: number | null } | null;
	kind: 'regular' | 'parts' | 'standing' | 'refund';
	part: { n: number; of: number; total: number | null } | null;
	branch: string | null;
	personId: number | null;
	accountId: number | null;
	/** the month it goes to, and the month its day of charge says */
	month: string;
	suggested: string;
	categoryId: number | null;
	/** where the category comes from: the owner's for this line, a rule (for the card, exact, by the name's beginning) */
	how: 'own' | 'card' | 'exact' | 'prefix' | null;
	ruleId: number | null;
	/** the owner's words about the merchant */
	ruleNote: string | null;
	ask: boolean;
	/** a category to suggest: the last answer for a merchant asked every time, or what the issuer's word has turned out to be */
	hint: number | null;
	conflict: Conflict | null;
	/** a monthly payment: its sum the month before, and whether it changed more than the threshold */
	repeat: { prev: number | null; changed: boolean } | null;
	/** the expected payment it closes */
	expected: number | null;
	/** a deal in parts written by hand (its key «manual:<id>») this line is a payment of: the deal takes the statement's key */
	adopt: string | null;
	futures: Future[];
	futuresOn: boolean;
	decision: 'take' | 'skip' | null;
	/** the part of the preview it stands in */
	where: Part;
	expenseId: number | null;
}

export interface SheetInfo {
	sheet: string;
	signature: string;
	card: string | null;
	charged: string | null;
	total: number | null;
	totalCurrency: string | null;
	lines: number;
	/** lines that were in the import already (the same file again) */
	again: number;
}
export interface FileInfo {
	name: string;
	sheets: SheetInfo[];
	/** sheets whose table was not found: their first rows, for the columns' wizard */
	unread: { sheet: string; sample: string[][]; signature: string | null }[];
}

export interface CardSum {
	card: string | null;
	accountId: number | null;
	personId: number | null;
	name: string | null;
	n: number;
	/** the lines' sum in shekels (foreign ones at their rate) */
	sum: number;
	/** what the statement itself says it charges, in shekels, when it says */
	total: number | null;
	/** the card's line in the month's balance */
	line: number | null;
}

/** what a card charges in the month: the statement's own total when it says one, else its lines' sum */
export const billOf = (c: Pick<CardSum, 'total' | 'sum'>) => c.total ?? c.sum;

/**
 * Why a card's bill is not what the month's records of the card add up to (the owner 9.12.2026: «реальные цифры по
 * двум картам семейного счёта… в симуляторе это не те цифры»): each statement line not in the month as it is, and each
 * record of the month the statement does not have. The lines add up to the bill less the records.
 */
export type GapWhy = 'skipped' | 'other' | 'open' | 'known' | 'moved' | 'gone' | 'edited' | 'in' | 'total';
export interface GapLine {
	why: GapWhy;
	date: string | null;
	merchant: string | null;
	/** agorot: + the bill has it, the records do not; − the other way round */
	amount: number;
	/** the month it went to, or came from */
	month?: string;
}
export interface BillGap {
	card: string;
	personId: number;
	name: string | null;
	bill: number;
	lines: GapLine[];
}

export interface Preview {
	month: string;
	period: { from: string; to: string };
	closed: boolean;
	importId: number | null;
	writtenAt: string | null;
	files: FileInfo[];
	cards: CardSum[];
	rows: Row[];
	/** how many lines stand in each part */
	counts: Partial<Record<Part, number>>;
	/** the lines ready to be written, and their sum */
	ready: { n: number; sum: number };
}

/** the thresholds of the comparison (the spec, «Стартовые пороги»): tuned by experience */
export interface Thresholds {
	/** a monthly payment's sum changed by more than this, % */
	repeatPct: number;
	/** a possible double: the sum within this %, the day within so many days */
	dupPct: number;
	dupDays: number;
	/** a name's beginning shared by at least so many letters */
	prefix: number;
}
export const THRESHOLDS: Thresholds = { repeatPct: 10, dupPct: 1, dupDays: 3, prefix: 6 };
