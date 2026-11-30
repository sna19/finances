import { sql } from 'drizzle-orm';
import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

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
		/** what the next month takes of this line: amount (label and sum) | label | none */
		carry: text().notNull().default('label'),
		note: text(),
		sortOrder: integer().notNull().default(0),
		createdAt: now(),
		updatedAt: now()
	},
	(t) => [index('lines_month').on(t.month, t.personId)]
);
