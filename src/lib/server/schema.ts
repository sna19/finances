import { sql } from 'drizzle-orm';
import { index, integer, primaryKey, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

const now = () =>
	text()
		.notNull()
		.default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`);

/**
 * The household's people: each keeps a balance of their own, and all of them together make the family's.
 * Two are made at the first start; the names are the owner's to set.
 */
export const people = sqliteTable('people', {
	id: integer().primaryKey({ autoIncrement: true }),
	name: text().notNull(),
	/** a palette key (lib/palette.ts): the colour of this person's records everywhere */
	color: text().notNull(),
	sortOrder: integer().notNull().default(0),
	createdAt: now()
});

/**
 * A bank account, a credit card or cash. It belongs to one person — the one whose balance carries its bill;
 * `joint` marks one that both use (the family card, the common account).
 */
export const accounts = sqliteTable('accounts', {
	id: integer().primaryKey({ autoIncrement: true }),
	personId: integer()
		.notNull()
		.references(() => people.id),
	/** card | bank | cash */
	kind: text().notNull(),
	name: text().notNull(),
	joint: integer({ mode: 'boolean' }).notNull().default(false),
	/** a card's last four digits (6.12.2026): its statements are known by them — never more of the number */
	last4: text(),
	sortOrder: integer().notNull().default(0),
	archivedAt: text(),
	createdAt: now()
});

/**
 * A line of a month's preliminary balance — what the spreadsheet's «מאזן» block held: a card's bill, a standing
 * order, an income. Money is kept in agorot. `expr` is what was typed («1115.27+1124.07»), `amount` — its value,
 * always as entered (positive): the section decides whether it is spent or received.
 */
export const lines = sqliteTable(
	'lines',
	{
		id: integer().primaryKey({ autoIncrement: true }),
		/** YYYY-MM */
		month: text().notNull(),
		personId: integer()
			.notNull()
			.references(() => people.id),
		/** start | cards | standing | bank | other | income */
		section: text().notNull(),
		accountId: integer().references(() => accounts.id),
		label: text().notNull().default(''),
		expr: text(),
		amount: integer(),
		/**
		 * Money passed to another person of the household (never in «income»): it leaves this balance, enters
		 * theirs, and is left out of the family's total — it did not leave the family.
		 */
		transferTo: integer().references(() => people.id),
		/** a transfer made to settle the month's shared expenses (stage 5); other transfers are not counted there */
		settles: integer({ mode: 'boolean' }).notNull().default(false),
		/**
		 * Money on the accounts or an income already on the common account for the month's card charges (owner
		 * 10.12.2026: «на счету уже отложены деньги, которые частично должны покрыть расходы… в балансе я уже добавил
		 * эту сумму в плюс»): the simulator takes it off what its person transfers. Only a line that adds.
		 */
		covers: integer({ mode: 'boolean' }).notNull().default(false),
		/** what the next month takes of this line: amount (label and sum) | label | none */
		carry: text().notNull().default('label'),
		note: text(),
		sortOrder: integer().notNull().default(0),
		/**
		 * A standing order's category (6.12.2026, the spec «Банковские постоянные платежи»): linked once, handed on to
		 * the months after; at the month's closing its sum becomes the category's fact. `noLink` — not to be asked.
		 */
		categoryId: integer(),
		noLink: integer({ mode: 'boolean' }).notNull().default(false),
		createdAt: now(),
		updatedAt: now()
	},
	(t) => [index('lines_month').on(t.month, t.personId)]
);

/**
 * The family's categories of spending — one tree for everybody (2.12.2026; until then each person kept a tree of
 * their own): groups («Машина») with categories under them («Топливо»), or plain categories without a group. The
 * names are the owner's, in any language. What each person plans and spends in a category is kept by month.
 */
export const categories = sqliteTable(
	'categories',
	{
		id: integer().primaryKey({ autoIncrement: true }),
		/** the group it stands in; null — a group itself, or a category outside the groups */
		parentId: integer(),
		isGroup: integer({ mode: 'boolean' }).notNull().default(false),
		name: text().notNull(),
		/** an expense of the family, not of the person alone (stage 5); on a group — all of its categories */
		shared: integer({ mode: 'boolean' }).notNull().default(false),
		/**
		 * Whom it is for, when it is not the family's (3.12.2026): one of the people — whoever pays it; null — the one who
		 * pays (as its group says, when it says); 0 — the one who pays, whatever the group says. With `shared` this
		 * makes the answers to «для кого»: the family, me, the other, whoever pays.
		 */
		forPersonId: integer(),
		/**
		 * A term of the category (3.12.2026): the day something about it ends — a discount, a trial, a contract — said
		 * in a few words, with the owner's own note (rich text, a few safe tags) and, when known, what a month of it
		 * costs after that day. The app shows it in red a month ahead, and plans the months after it at the new price.
		 */
		termDate: text(),
		termWhat: text(),
		termNote: text(),
		termAfterExpr: text(),
		termAfter: integer(),
		/** how often it is paid, in months: 1 — every month; 2, 3, 4, 6, 12 — once in so many, counted from `anchor` */
		every: integer().notNull().default(1),
		/** YYYY-MM: a month in which it is paid */
		anchor: text(),
		sortOrder: integer().notNull().default(0),
		archivedAt: text(),
		createdAt: now()
	},
	(t) => [index('categories_parent').on(t.parentId)]
);

/**
 * A category in a month, for one person: the frame (plan) and what was spent (fact). Both are typed as amounts
 * are — a number or a sum of the purchases («330+300») — and kept with their value in agorot.
 */
export const categoryMonths = sqliteTable(
	'category_months',
	{
		categoryId: integer()
			.notNull()
			.references(() => categories.id),
		personId: integer()
			.notNull()
			.references(() => people.id),
		/** YYYY-MM */
		month: text().notNull(),
		planExpr: text(),
		plan: integer(),
		factExpr: text(),
		fact: integer(),
		/** paid as planned (3.12.2026): the tick of the month's payments, kept where the plan is */
		paid: integer({ mode: 'boolean' }).notNull().default(false),
		/** switched off for this month (3.12.2026): the plan is kept, not counted — it is not paid this month */
		off: integer({ mode: 'boolean' }).notNull().default(false),
		/**
		 * The plan as it was approved (2.12.2026): what the month counted of this cell when its plan was approved —
		 * 0 for one switched off. Null — the month's plan is not approved, or the cell was made after that.
		 */
		plan0: integer(),
		updatedAt: now()
	},
	(t) => [primaryKey({ columns: [t.categoryId, t.personId, t.month] }), index('category_months_month').on(t.month)]
);

/**
 * The month's three phases (2.12.2026): planned — its plan approved — closed. An approved plan is changed only on
 * purpose (the cells keep what was approved in `plan0`); a closed month is not changed at all until it is opened.
 * `note` — the owner's conclusions of the month, shown again when the next one is planned. `pad` — the month's
 * notepad (10.12.2026): check sums and reckonings written while the month runs, the same for both people.
 */
export const monthStates = sqliteTable('month_states', {
	/** YYYY-MM */
	month: text().primaryKey(),
	approvedAt: text(),
	closedAt: text(),
	note: text(),
	pad: text(),
	/** sums already on the common account, typed in the simulator with why (JSON, `Reserve[]`, lib/sim.ts) */
	reserves: text(),
	/** where the month's closing stopped (0 — not begun) and what was answered in it (JSON, lib/closing.ts) */
	closeStep: integer().notNull().default(0),
	closeData: text(),
	updatedAt: now()
});

/**
 * Named benchmarks (3.12.2026): a plan kept under a name, to take a month's plan from and to weigh the months of
 * the year against. Its numbers stand in `category_months` under `key` — a month no calendar has (lib/template.ts).
 */
export const templates = sqliteTable('templates', {
	id: integer().primaryKey({ autoIncrement: true }),
	key: text().notNull().unique(),
	name: text().notNull(),
	createdAt: now()
});

/**
 * The month's journal (2.12.2026): an expense written when it happens — cash at the market, a payment that was not
 * planned. It belongs to a category and to the person who paid; the category's fact of the month is what is typed
 * into its cell without a record plus the records. Statements, when they come, will bring their lines here too.
 */
export const expenses = sqliteTable(
	'expenses',
	{
		id: integer().primaryKey({ autoIncrement: true }),
		/** the family's month it counts in, YYYY-MM */
		month: text().notNull(),
		/** the day it was paid, YYYY-MM-DD */
		date: text().notNull(),
		categoryId: integer()
			.notNull()
			.references(() => categories.id),
		personId: integer()
			.notNull()
			.references(() => people.id),
		amountExpr: text(),
		/** agorot */
		amount: integer().notNull(),
		note: text(),
		cash: integer({ mode: 'boolean' }).notNull().default(false),
		/** where it came from (6.12.2026): manual — typed | statement — a card's statement | bank — the bank's standing orders */
		source: text().notNull().default('manual'),
		/** the import that wrote it: undoing the import takes it away */
		importId: integer(),
		/** the balance's standing order it confirms at the month's closing */
		lineId: integer(),
		/** a foreign charge: its sum in hundredths of `currency`, and the rate it was counted at */
		origAmount: integer(),
		currency: text(),
		rate: real(),
		createdAt: now()
	},
	(t) => [index('expenses_month').on(t.month), index('expenses_category').on(t.categoryId), index('expenses_import').on(t.importId)]
);

/**
 * A part of a payment made for someone else (6.12.2026, the owner: a tax paid whole by one of the two, with the
 * other's money and a third person's in it — «переключать раз с разделением, а другой раз без»): the record stays whole — that is
 * what the bank charged — and its parts say whom they were for: the other person of the two (`forPersonId`; it is a
 * debt between them, settled with the month) or someone outside the budget (`other`, a name; `returned` — paid back).
 */
export const expenseParts = sqliteTable(
	'expense_parts',
	{
		id: integer().primaryKey({ autoIncrement: true }),
		expenseId: integer()
			.notNull()
			.references(() => expenses.id, { onDelete: 'cascade' }),
		forPersonId: integer().references(() => people.id),
		other: text(),
		/** agorot */
		amount: integer().notNull(),
		returned: integer({ mode: 'boolean' }).notNull().default(false)
	},
	(t) => [index('expense_parts_expense').on(t.expenseId)]
);

/**
 * A statement's format as it is remembered (6.12.2026, the month's end): known by the headings of its table — its
 * signature — not by the card. `format` is lib/import/statement.ts's Format as JSON: the row of the headings and what
 * each column holds. Made when a file is first read (the headings recognised) or by the columns' wizard.
 */
export const importFormats = sqliteTable('import_formats', {
	id: integer().primaryKey({ autoIncrement: true }),
	signature: text().notNull().unique(),
	name: text(),
	format: text().notNull(),
	usedAt: text(),
	createdAt: now()
});

/**
 * The statements of a month (6.12.2026): one import per month, files added to it one after another. Nothing of it is
 * in the month until «Записать»; written lines are expenses with `import_id`, and undoing the import takes them away.
 * `files` — what was read of each file (its sheets, cards, totals) and the sheets that were not read, as JSON.
 */
export const imports = sqliteTable('imports', {
	id: integer().primaryKey({ autoIncrement: true }),
	month: text().notNull().unique(),
	files: text().notNull().default('[]'),
	createdAt: now(),
	writtenAt: text()
});

/**
 * A line of a statement in an import, with what was decided about it. The category, the month and the decision are
 * the owner's for this line; when they are empty the rules and the statement decide (lib/server/statements.ts).
 */
export const importRows = sqliteTable(
	'import_rows',
	{
		id: integer().primaryKey({ autoIncrement: true }),
		importId: integer()
			.notNull()
			.references(() => imports.id),
		file: text().notNull(),
		sheet: text().notNull(),
		row: integer().notNull(),
		card: text(),
		/** YYYY-MM-DD: the purchase, the charge */
		date: text().notNull(),
		charged: text(),
		merchant: text().notNull(),
		/** the merchant's key (lib/import/keys.ts) */
		key: text().notNull(),
		note: text().notNull().default(''),
		/** what the card charges, in hundredths of `currency` */
		amount: integer().notNull(),
		currency: text().notNull().default('ILS'),
		/** shekels for a unit of `currency`, for a foreign charge: the Bank of Israel's, or typed */
		rate: real(),
		deal: integer(),
		dealCurrency: text(),
		/** regular | parts | standing | refund */
		kind: text().notNull(),
		partN: integer(),
		partOf: integer(),
		partTotal: integer(),
		branch: text(),
		fingerprint: text().notNull(),
		/** the owner's: the category of this line (an exception to the rule), the month it goes to, take | skip */
		categoryId: integer(),
		month: text(),
		decision: text(),
		/** a deal in parts: put its next payments into their months (the owner may untick it) */
		futures: integer({ mode: 'boolean' }).notNull().default(true),
		/** the record it became */
		expenseId: integer()
	},
	(t) => [index('import_rows_import').on(t.importId), index('import_rows_fingerprint').on(t.fingerprint), index('import_rows_key').on(t.key)]
);

/**
 * A rule «merchant → category» (6.12.2026): learnt once, kept for all months. `card` — for that card only; `ask` — the
 * merchant is two-sided and is asked about every time (the last answer is a hint); `note` — the owner's own words about
 * it, shown wherever it comes. A rule may keep only a note.
 */
export const merchantRules = sqliteTable(
	'merchant_rules',
	{
		id: integer().primaryKey({ autoIncrement: true }),
		key: text().notNull(),
		card: text(),
		categoryId: integer(),
		ask: integer({ mode: 'boolean' }).notNull().default(false),
		note: text(),
		/** the merchant's name as a statement wrote it */
		sample: text(),
		hits: integer().notNull().default(0),
		lastSeen: text(),
		/** the import it was made in: undoing that import may take it away */
		importId: integer(),
		createdAt: now()
	},
	(t) => [index('merchant_rules_key').on(t.key)]
);

/** What an issuer's word for a business («ביטוח ופיננסים») has turned out to be in the family's categories: a hint */
export const issuerHints = sqliteTable(
	'issuer_hints',
	{
		word: text().notNull(),
		categoryId: integer().notNull(),
		hits: integer().notNull().default(1)
	},
	(t) => [primaryKey({ columns: [t.word, t.categoryId] })]
);

/**
 * A payment that will come (6.12.2026): the next payments of a deal paid in parts, put into their months when its
 * payment came in a statement. When it comes it is closed by its record; one that does not come is seen at the month's
 * end. A month's plan of a category is its typed plan and what is expected in it.
 */
export const expectedPayments = sqliteTable(
	'expected_payments',
	{
		id: integer().primaryKey({ autoIncrement: true }),
		month: text().notNull(),
		categoryId: integer().notNull(),
		personId: integer().notNull(),
		card: text(),
		key: text().notNull(),
		merchant: text().notNull(),
		amount: integer().notNull(),
		partN: integer().notNull(),
		partOf: integer().notNull(),
		partTotal: integer(),
		importId: integer(),
		/** open | paid | closed (will not come) */
		status: text().notNull().default('open'),
		expenseId: integer(),
		createdAt: now()
	},
	(t) => [index('expected_month').on(t.month)]
);

/**
 * A proposal for the next month answered at the month's closing (6.12.2026, stage 3): the proposals themselves are
 * worked out from the month; kept is the answer, and for one taken — what it was (`data`) and what it did (`result`).
 */
export const monthProposals = sqliteTable(
	'month_proposals',
	{
		id: integer().primaryKey({ autoIncrement: true }),
		/** the month that proposes; what is taken goes into the month after it */
		month: text().notNull(),
		kind: text().notNull(),
		key: text().notNull(),
		/** yes | no */
		status: text().notNull(),
		data: text().notNull(),
		result: text(),
		decidedAt: text()
	},
	(t) => [uniqueIndex('month_proposals_key').on(t.month, t.kind, t.key)]
);

/** The Bank of Israel's rate of a day, kept once read */
export const fxRates = sqliteTable(
	'fx_rates',
	{
		currency: text().notNull(),
		date: text().notNull(),
		rate: real().notNull()
	},
	(t) => [primaryKey({ columns: [t.currency, t.date] })]
);

/**
 * A future expense to save for (stage 4): a yearly one (car insurance every February) or a one-off with a date
 * (a computer by June). `saved` is what is already set aside for it; the app says how much a month is still needed.
 */
export const goals = sqliteTable(
	'goals',
	{
		id: integer().primaryKey({ autoIncrement: true }),
		personId: integer()
			.notNull()
			.references(() => people.id),
		name: text().notNull(),
		/** yearly | once */
		kind: text().notNull(),
		/** yearly: the month of the year, «02»; once: the month it is due, «2027-06» */
		due: text().notNull(),
		amountExpr: text(),
		amount: integer().notNull(),
		savedExpr: text(),
		saved: integer().notNull().default(0),
		/** the month whose contribution is already set aside (one tap a month) */
		savedMonth: text(),
		/** yearly: the last occurrence paid, YYYY-MM — the next one is the first after it */
		paidThrough: text(),
		note: text(),
		sortOrder: integer().notNull().default(0),
		/** the category it belongs to: the future expenses are grouped by its group */
		categoryId: integer(),
		/** once: paid and closed */
		doneAt: text(),
		createdAt: now()
	},
	(t) => [index('goals_person').on(t.personId)]
);

/**
 * A payment planned for a month (1.12.2026, the month's planner): what is to be paid and who pays it — halves
 * between the two, or one of them all of it. It may come from a future expense due that month, and may repeat
 * every month.
 */
export const planItems = sqliteTable(
	'plan_items',
	{
		id: integer().primaryKey({ autoIncrement: true }),
		/** YYYY-MM */
		month: text().notNull(),
		name: text().notNull().default(''),
		amountExpr: text(),
		amount: integer(),
		/** none — collected, not divided yet; split — halves; person — `personId` pays it all; parts — `personId` takes `share` */
		who: text().notNull().default('split'),
		personId: integer().references(() => people.id),
		/** the day of the month it falls on, when known */
		day: integer(),
		done: integer({ mode: 'boolean' }).notNull().default(false),
		/** repeats: the month it falls in next can take it over */
		repeat: integer({ mode: 'boolean' }).notNull().default(false),
		/** a repeating one: once in so many months (1 — every month) */
		every: integer().notNull().default(1),
		/** the future expense (goals) it was taken from */
		goalId: integer(),
		/** who = parts: the part `personId` takes of it, typed as amounts are; the other takes the rest */
		shareExpr: text(),
		share: integer(),
		/** the category it stands under (of either person's tree): the list is grouped by its group */
		categoryId: integer(),
		note: text(),
		sortOrder: integer().notNull().default(0),
		createdAt: now()
	},
	(t) => [index('plan_items_month').on(t.month)]
);

/**
 * Tags (2.12.2026): a word that cuts across the people and the categories — a car, a child, a project. An expense
 * carries any number of them; a tag shows what was spent under it.
 */
export const tags = sqliteTable('tags', {
	id: integer().primaryKey({ autoIncrement: true }),
	name: text().notNull(),
	createdAt: now()
});

/** A tag on a thing: kind — plan (a planned payment) | goal (a future expense); refId — its id */
export const tagLinks = sqliteTable(
	'tag_links',
	{
		tagId: integer()
			.notNull()
			.references(() => tags.id),
		kind: text().notNull(),
		refId: integer().notNull()
	},
	(t) => [primaryKey({ columns: [t.tagId, t.kind, t.refId] }), index('tag_links_ref').on(t.kind, t.refId)]
);

/**
 * A part of a category's month that belongs to a tag (3.12.2026): the category «Обслуживание» keeps the whole sum,
 * and under it — how much of it went to each car. A person's plan and fact of the category, by tag; what the tags do
 * not cover stays «without a tag».
 */
export const categoryTagMonths = sqliteTable(
	'category_tag_months',
	{
		categoryId: integer()
			.notNull()
			.references(() => categories.id),
		personId: integer()
			.notNull()
			.references(() => people.id),
		month: text().notNull(),
		tagId: integer()
			.notNull()
			.references(() => tags.id),
		planExpr: text(),
		plan: integer(),
		factExpr: text(),
		fact: integer()
	},
	(t) => [primaryKey({ columns: [t.categoryId, t.personId, t.month, t.tagId] }), index('category_tag_months_month').on(t.month)]
);

/**
 * A comment on a number (2.12.2026, as a note on a cell of a spreadsheet): the key says which number it is —
 * «cell:<category>:<person>:<month>:plan|fact», «trip:<article>:<person>:ils|cur», «trip:<article>:plan». A line of the
 * balance, a planned payment and a future expense keep their comment in their own `note`.
 */
export const comments = sqliteTable('comments', {
	key: text().primaryKey(),
	text: text().notNull(),
	updatedAt: now()
});

/**
 * The diary (5.12.2026, owner: «сделай точно такой же дневник, как в инвестициях; дневник на первом месте; личные
 * записи, или расход / категория / группа, которую нужно рассмотреть, проверить или решить»). An entry is a few words
 * of one's own; it may be about a thing of the budget (`subject`) and may be something to come back to — then it
 * stays open until it is marked done. An answer continues the entry's thread.
 */
export const diaryEntries = sqliteTable(
	'diary_entries',
	{
		id: integer().primaryKey({ autoIncrement: true }),
		createdAt: now(),
		updatedAt: text(),
		/** whose word it is; null — the family's */
		personId: integer().references(() => people.id),
		/** note — a thought; review | check | decide — to come back to, open until done */
		kind: text().notNull().default('note'),
		/** a few plain tags (lib/rich.ts) */
		body: text().notNull(),
		/** what it is about: «category:12», «expense:340», «goal:7», «month:2026-12»; null — personal */
		subject: text(),
		/** the subject's name as it was when written: the thing may be renamed or removed later */
		subjectLabel: text(),
		/** an answer: the entry it continues */
		parentId: integer(),
		doneAt: text(),
		archivedAt: text()
	},
	(t) => [index('diary_parent').on(t.parentId), index('diary_subject').on(t.subject)]
);

/** The family's own settings, key → value (JSON): how the shared expenses are split, and what comes later */
export const settings = sqliteTable('settings', {
	key: text().primaryKey(),
	value: text().notNull()
});

/**
 * A trip as a project with a budget (stage 7): articles of spending with a plan, and what each of the two paid —
 * in shekels and in the trip's currency at the trip's own rate.
 */
export const trips = sqliteTable('trips', {
	id: integer().primaryKey({ autoIncrement: true }),
	name: text().notNull(),
	/** YYYY-MM: when it is */
	month: text().notNull(),
	/** the currency spent there besides shekels: EUR, USD… */
	currency: text().notNull().default('EUR'),
	/** shekels for one unit of it */
	rate: real().notNull().default(0),
	note: text(),
	/** the future expense that saves for this trip, when one was made from it */
	goalId: integer(),
	createdAt: now()
});

export const tripArticles = sqliteTable(
	'trip_articles',
	{
		id: integer().primaryKey({ autoIncrement: true }),
		tripId: integer()
			.notNull()
			.references(() => trips.id),
		name: text().notNull(),
		planExpr: text(),
		plan: integer(),
		sortOrder: integer().notNull().default(0)
	},
	(t) => [index('trip_articles_trip').on(t.tripId)]
);

/** What a person paid on an article: a sum in shekels and a sum in the trip's currency, both typed as amounts are */
export const tripFacts = sqliteTable(
	'trip_facts',
	{
		articleId: integer()
			.notNull()
			.references(() => tripArticles.id),
		personId: integer()
			.notNull()
			.references(() => people.id),
		ilsExpr: text(),
		ils: integer(),
		curExpr: text(),
		/** in hundredths of the currency's unit */
		cur: integer()
	},
	(t) => [primaryKey({ columns: [t.articleId, t.personId] })]
);
