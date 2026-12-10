/**
 * The preliminary balance of a month (the spreadsheet's «מאזן»), apart from the database: each person's lines in
 * the sheet's order with a running total, and the family's total, where money passed between the two is left out.
 */
export const SECTIONS = ['start', 'cards', 'standing', 'bank', 'other', 'income'] as const;
export type Section = (typeof SECTIONS)[number];
export const isSection = (v: unknown): v is Section => SECTIONS.includes(v as Section);
/** what a section does to the balance: money on the accounts and income add, the rest is spent */
export const signOf = (s: Section) => (s === 'start' || s === 'income' ? 1 : -1);
/** what a new line of the section hands on to the next month by default */
export const CARRY_DEFAULT: Record<Section, Carry> = { start: 'label', cards: 'label', standing: 'amount', bank: 'label', other: 'none', income: 'label' };
export type Carry = 'amount' | 'label' | 'none';
export const CARRIES: Carry[] = ['amount', 'label', 'none'];

export interface Line {
	id: number;
	month: string;
	personId: number;
	section: Section;
	accountId: number | null;
	label: string;
	expr: string | null;
	amount: number | null;
	transferTo: number | null;
	/** a transfer that settles the month's shared expenses */
	settles: boolean;
	/** money on the accounts or an income already on the common account: the simulator takes it off the transfer */
	covers: boolean;
	carry: Carry;
	note: string | null;
	sortOrder: number;
	/** a standing order's category: its sum becomes that category's fact at the closing; `noLink` — never asked */
	categoryId: number | null;
	noLink: boolean;
}

export interface Row {
	line: Line;
	/** shown here as received from the other person: the line itself is theirs */
	mirror: boolean;
	/** signed: what it does to this balance */
	value: number;
	running: number;
}

export interface PersonBalance {
	personId: number;
	sections: { section: Section; rows: Row[]; total: number }[];
	start: number;
	spent: number;
	income: number;
	/** of `spent`: passed to the other person; of `income`: received from them */
	passed: number;
	received: number;
	balance: number;
}

const order = (a: Line, b: Line) => a.sortOrder - b.sortOrder || a.id - b.id;

export function personBalance(personId: number, all: Line[]): PersonBalance {
	const own = all.filter((l) => l.personId === personId);
	const mirrors = all.filter((l) => l.transferTo === personId && l.personId !== personId && l.section !== 'income' && l.section !== 'start');
	let running = 0;
	const out: PersonBalance = { personId, sections: [], start: 0, spent: 0, income: 0, passed: 0, received: 0, balance: 0 };
	for (const section of SECTIONS) {
		const rows: Row[] = [];
		const push = (line: Line, mirror: boolean) => {
			const value = (mirror ? 1 : signOf(section)) * (line.amount ?? 0);
			running += value;
			rows.push({ line, mirror, value, running });
			if (section === 'start') out.start += value;
			else if (value >= 0 && (mirror || section === 'income')) out.income += value;
			else out.spent -= value;
			if (mirror) out.received += value;
			else if (line.transferTo && section !== 'income' && section !== 'start') out.passed -= value;
		};
		for (const l of own.filter((l) => l.section === section).sort(order)) push(l, false);
		// what the other person passed here stands at the end of the income
		if (section === 'income') for (const l of mirrors.sort(order)) push(l, true);
		out.sections.push({ section, rows, total: rows.reduce((s, r) => s + r.value, 0) });
	}
	out.balance = out.start + out.income - out.spent;
	return out;
}

export interface FamilyBalance {
	start: number;
	spent: number;
	income: number;
	balance: number;
	/** money that only changed hands inside the family: counted in nobody's spending or income here */
	inside: number;
}

/** Everything together: the sum of the people without what they passed to each other */
export function familyBalance(balances: PersonBalance[]): FamilyBalance {
	const sum = (f: (b: PersonBalance) => number) => balances.reduce((s, b) => s + f(b), 0);
	const inside = sum((b) => b.received);
	const start = sum((b) => b.start);
	// a transfer to someone outside the list of people would not be mirrored: only the mirrored part is taken out
	const spent = sum((b) => b.spent) - inside;
	const income = sum((b) => b.income) - inside;
	return { start, spent, income, balance: start + income - spent, inside };
}

/**
 * The month without the money the two pass to each other (owner 10.12.2026: «увидеть без и с переводами — это даёт
 * более точную картину»): each one's own money only — what their own accounts take and bring. The family's total is
 * the same either way: a transfer between the two is never in it.
 */
export const isTransfer = (l: Line) => l.transferTo !== null && l.section !== 'income' && l.section !== 'start';
export const withoutTransfers = (lines: Line[]) => lines.filter((l) => !isTransfer(l));

/** The lines the next month starts with: what each line hands on, in the same order */
export function carried(prev: Line[], month: string): Omit<Line, 'id'>[] {
	return prev
		.filter((l) => l.carry !== 'none')
		.sort(order)
		.map((l) => ({ ...l, id: undefined, month, expr: l.carry === 'amount' ? l.expr : null, amount: l.carry === 'amount' ? l.amount : null, note: null, settles: false, covers: false }) as Omit<Line, 'id'>);
}
