/**
 * The month's frame (stage 2), apart from the database: the family's categories — one tree for everybody since
 * 2.12.2026 — as groups with a person's plan, their fact and
 * what is left, a running total of the fact as in the spreadsheet, and the frame's balance against the income.
 */
export interface Category {
	id: number;
	parentId: number | null;
	isGroup: boolean;
	name: string;
	/** the family's expense (stage 5); on a group — all of its categories */
	shared: boolean;
	/** not the family's: the person it is for (whoever pays); null — as its group, or the one who pays; 0 — the one who pays, whatever its group says */
	forPersonId?: number | null;
	/** a term: the day (YYYY-MM-DD) something about it ends, what it is, the owner's note, a month's price after it */
	termDate?: string | null;
	termWhat?: string | null;
	termNote?: string | null;
	termAfterExpr?: string | null;
	termAfter?: number | null;
	/** paid once in so many months (1 — every month), counted from `anchor` (YYYY-MM) */
	every: number;
	anchor: string | null;
	sortOrder: number;
	archived: boolean;
}

/** How often a thing may be paid, in months */
export const EVERY = [1, 2, 3, 4, 6, 12] as const;
const between = (from: string, to: string) => (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5)) - Number(from.slice(5));

/**
 * Whether a category is paid in a month (owner 2.12.2026: «некоторые расходы не ежемесячные, а раз в два месяца, а то
 * и в четыре, а то и в год; эти расходы нужно как-то отключать»): a monthly one — always; one paid once in N months — in
 * its anchor month and every N-th month from it, back and forth.
 */
export function dueIn(c: Pick<Category, 'every' | 'anchor'>, month: string): boolean {
	if (c.every <= 1 || !c.anchor) return true;
	return ((between(c.anchor, month) % c.every) + c.every) % c.every === 0;
}
/** The first month, this one or later, in which it is paid */
export function nextDueMonth(c: Pick<Category, 'every' | 'anchor'>, month: string): string {
	let m = month;
	for (let i = 0; i < 12 && !dueIn(c, m); i++) {
		const [y, mo] = m.split('-').map(Number);
		m = mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, '0')}`;
	}
	return m;
}
export interface Cell {
	categoryId: number;
	/** whose plan and fact these are: the tree is the family's, the numbers are each person's */
	personId: number;
	planExpr: string | null;
	plan: number | null;
	factExpr: string | null;
	fact: number | null;
	/** paid as planned: ticked in the month's list */
	paid?: boolean;
	/** switched off for this month: the plan is kept but not counted */
	off?: boolean;
	/** what the month counted of this cell when its plan was approved; absent — not approved, or made after that */
	plan0?: number | null;
	/**
	 * what the deals in parts expect of this cell in the month (6.12.2026, the spec: «план категории = ожидаемые
	 * платежи + набранная вручную часть»): already in `plan` and `plan0`; `planExpr` is the typed part alone
	 */
	expected?: number;
}
/** A payment of a deal in parts expected in a month — made by a card's statement; a part of its category's plan */
export interface Installment {
	id: number;
	month: string;
	categoryId: number;
	personId: number;
	merchant: string;
	amount: number;
	n: number;
	of: number;
	/** open — waited for; paid — came */
	status: 'open' | 'paid';
}
/** A part of a category's month under a tag: a person's plan and fact of it */
export interface TagCell {
	categoryId: number;
	personId: number;
	tagId: number;
	planExpr: string | null;
	plan: number | null;
	factExpr: string | null;
	fact: number | null;
}
export interface FrameRow {
	cat: Category;
	cell: Cell | null;
	plan: number;
	fact: number;
	/** the plan not spent yet; negative — over the frame */
	left: number;
	runningFact: number;
}
export interface FrameGroup {
	/** null — the categories that stand outside the groups */
	group: Category | null;
	rows: FrameRow[];
	plan: number;
	fact: number;
}
export interface PersonFrame {
	personId: number;
	groups: FrameGroup[];
	plan: number;
	fact: number;
}

const order = (a: Category, b: Category) => a.sortOrder - b.sortOrder || a.id - b.id;

/** An archived category shows only in a month where it still carries a number */
export function personFrame(personId: number, cats: Category[], cells: Cell[]): PersonFrame {
	const cell = new Map(cells.filter((c) => c.personId === personId).map((c) => [c.categoryId, c]));
	const mine = cats;
	const live = (c: Category) => !c.archived || !!(cell.get(c.id)?.plan || cell.get(c.id)?.fact);
	let running = 0;
	const rowsOf = (list: Category[]): FrameRow[] =>
		list
			.filter(live)
			.sort(order)
			.map((cat) => {
				const c = cell.get(cat.id) ?? null;
				// switched off for the month: the sum stays typed, the month does not count it
				const plan = c?.off ? 0 : (c?.plan ?? 0);
				const fact = c?.fact ?? 0;
				running += fact;
				return { cat, cell: c, plan, fact, left: plan - fact, runningFact: running };
			});
	const groups: FrameGroup[] = [];
	const make = (group: Category | null, list: Category[]) => {
		const rows = rowsOf(list);
		if (!group && !rows.length) return;
		if (group?.archived && !rows.length) return;
		groups.push({ group, rows, plan: rows.reduce((s, r) => s + r.plan, 0), fact: rows.reduce((s, r) => s + r.fact, 0) });
	};
	// top level in one order: a group with its categories, or a category that stands alone
	const top = mine.filter((c) => c.parentId === null).sort(order);
	const loose: Category[] = [];
	for (const c of top) {
		if (c.isGroup) {
			make(null, loose.splice(0));
			make(c, mine.filter((x) => x.parentId === c.id));
		} else loose.push(c);
	}
	make(null, loose);
	return { personId, groups, plan: groups.reduce((s, g) => s + g.plan, 0), fact: groups.reduce((s, g) => s + g.fact, 0) };
}

export interface FrameBalance {
	income: number;
	plan: number;
	/** income not given to any category yet; negative — the frame is wider than the income */
	free: number;
	fact: number;
	/** the plan not spent yet */
	left: number;
	/** what the month's balance says leaves the accounts (cards, standing orders, bank, other), without transfers */
	charged: number;
	/** of the charged, not yet put into categories; negative — more in categories than was charged */
	unsorted: number;
}

export function frameBalance(f: { plan: number; fact: number }, income: number, charged: number): FrameBalance {
	return { income, plan: f.plan, free: income - f.plan, fact: f.fact, left: f.plan - f.fact, charged, unsorted: charged - f.fact };
}

/** A usual tree to start from, [Russian, Hebrew]: the groups of a family's month */
export const STARTER: { name: [string, string]; items: [string, string][] }[] = [
	{ name: ['Дом', 'משק בית'], items: [['Коммунальные платежи', 'חשבונות בית'], ['Связь и интернет', 'תקשורת ואינטרנט'], ['Страховки и больничная касса', 'ביטוחים וקופת חולים'], ['Подписки', 'מנויים'], ['Комиссии', 'עמלות'], ['Наличные', 'מזומן']] },
	{ name: ['Машина', 'רכב'], items: [['Топливо', 'דלק'], ['Парковка', 'חניה'], ['Платные дороги', 'כבישי אגרה'], ['Страховка', 'ביטוח רכב'], ['Ремонт и обслуживание', 'טיפולים ותיקונים'], ['Общественный транспорт', 'תחבורה ציבורית']] },
	{ name: ['Дети', 'ילדים'], items: [['Школа и сад', 'בית ספר וגן'], ['Кружки', 'חוגים'], ['Покупки детям', 'קניות לילדים'], ['Карманные деньги', 'דמי כיס']] },
	{ name: ['Рестораны', 'מסעדות'], items: [['Рестораны', 'מסעדות'], ['Кафе', 'בתי קפה']] },
	{ name: ['Досуг', 'בילוי'], items: [['Театр и кино', 'תיאטרון וקולנוע'], ['Поездки', 'טיולים'], ['Развлечения', 'פעילויות']] },
	{ name: ['Еда', 'אוכל'], items: [['Супермаркет', 'סופרמרקט'], ['Магазин у дома', 'מכולת'], ['Еда на работе', 'אוכל בעבודה'], ['Готовая еда', 'אוכל מוכן']] },
	{ name: ['Покупки', 'קניות'], items: [['Одежда', 'ביגוד'], ['Дом и сад', 'בית וגינה'], ['Онлайн', 'קניות באינטרנט'], ['Книги', 'ספרים'], ['Подарки', 'מתנות'], ['Красота и уход', 'טיפוח'], ['Аптека', 'בית מרקחת']] },
	{ name: ['Накопления', 'חיסכון'], items: [['Накопления', 'חיסכון']] }
];
