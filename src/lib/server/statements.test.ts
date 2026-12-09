import { describe, expect, it } from 'vitest';
import { statementA, statementB, statementC } from '../import/fixtures.js';
import { openDb } from './db.js';
import { addLine, editLine, InputError, listPeople, monthLines, saveAccount, setPeriod } from './budget.js';
import { saveCategory } from './frame.js';
import { listExpenses, moveExpenses, saveExpense } from './expenses.js';
import { closeMonth } from './months.js';
import { addFile, billGaps, cardBills, decide, decideMany, preview, remap, setCard, setRow, takeBills, undo, write, type Fetch } from './statements.js';

/** the Bank of Israel, as the tests have it: a dollar is 3.70 on every working day of November and December */
const boi: Fetch = async () => {
	const rows = ['SERIES_CODE,TIME_PERIOD,OBS_VALUE'];
	for (let d = Date.UTC(2026, 10, 1); d <= Date.UTC(2026, 11, 31); d += 864e5) if (![5, 6].includes(new Date(d).getUTCDay())) rows.push(`RER_USD_ILS,${new Date(d).toISOString().slice(0, 10)},3.70`);
	return rows.join('\n');
};
const offline: Fetch = async () => {
	throw new Error('offline');
};

function setup() {
	const { sqlite: db } = openDb(':memory:');
	setPeriod(db, { day: 10, naming: 'start' });
	const [a, b] = listPeople(db);
	const cat = (name: string) => saveCategory(db, { name });
	const c = { food: cat('Еда'), home: cat('Дом'), subs: cat('Подписки'), gifts: cat('Подарки'), bills: cat('Коммуналка'), misc: cat('Разное') };
	const cardA = saveAccount(db, { personId: a.id, kind: 'card', name: 'Карта А' });
	return { db, a, b, c, cardA };
}
const where = (p: ReturnType<typeof preview>, merchant: string) => p.rows.filter((r) => r.merchant === merchant).map((r) => r.where);
const row = (p: ReturnType<typeof preview>, merchant: string) => p.rows.find((r) => r.merchant === merchant)!;

describe('the month\'s statements', () => {
	it('a file read once: the same file again adds nothing; an unknown card is asked once', async () => {
		const { db, a, cardA } = setup();
		const info = await addFile(db, '2026-11', 'a.xlsx', statementA(), offline);
		expect(info.sheets).toMatchObject([{ card: '1111', lines: 5, again: 0 }]);
		const again = await addFile(db, '2026-11', 'a.xlsx', statementA(), offline);
		expect(again.sheets[0].again).toBe(5);
		let p = preview(db, '2026-11');
		expect(p.rows).toHaveLength(5);
		expect(p.counts).toEqual({ card: 5 });
		expect(p.cards).toMatchObject([{ card: '1111', accountId: null, n: 5, sum: 56240, total: 56240 }]);
		setCard(db, { card: '1111', accountId: cardA });
		p = preview(db, '2026-11');
		expect(p.cards[0]).toMatchObject({ accountId: cardA, personId: a.id });
		expect(p.counts.card).toBeUndefined();
		expect(() => setCard(db, { card: '12' })).toThrow(InputError);
	});

	it('the month by the day of charge: the bill of the 10th of December closes November', async () => {
		const { db, cardA } = setup();
		setCard(db, { card: '1111', accountId: cardA });
		await addFile(db, '2026-11', 'a.xlsx', statementA('11-12-2026'), offline);
		expect(preview(db, '2026-11').rows.every((r) => r.suggested === '2026-12')).toBe(true);
		expect(preview(db, '2026-11').counts.other).toBe(5);
		const { db: db2, cardA: c2 } = setup();
		setCard(db2, { card: '1111', accountId: c2 });
		await addFile(db2, '2026-11', 'a.xlsx', statementA('10-12-2026'), offline);
		expect(preview(db2, '2026-11').rows.every((r) => r.suggested === '2026-11')).toBe(true);
	});

	it('a merchant answered once — for this time, or always; «ask always» asks again with a hint', async () => {
		const { db, b, c } = setup();
		setCard(db, { card: '2222', name: 'Карта Б', personId: b.id });
		await addFile(db, '2026-11', 'b.xlsx', statementB('2222', '10/12/2026'), boi);
		let p = preview(db, '2026-11');
		expect(p.counts.decide).toBe(7);
		expect(row(p, 'CLOUDY').amount).toBe(3700);
		decide(db, '2026-11', { key: 'סופר דוגמה', categoryId: c.food, always: true, note: 'большой магазин' });
		decide(db, '2026-11', { key: 'מכולת השכונה', categoryId: c.food, always: false });
		decide(db, '2026-11', { key: 'paypal · streamflix', categoryId: c.subs, always: false, ask: true });
		p = preview(db, '2026-11');
		expect(row(p, 'סופר דוגמה')).toMatchObject({ where: 'month', categoryId: c.food, how: 'exact', ruleNote: 'большой магазин' });
		expect(row(p, 'מכולת השכונה 12')).toMatchObject({ where: 'month', how: 'own' });
		expect(row(p, 'PAYPAL *STREAMFLIX')).toMatchObject({ where: 'month', how: 'own', ask: true, hint: c.subs });
		expect(row(p, 'דמי כרטיס').where).toBe('zero');
		// the next month: the rule answers by itself, «only this time» is asked again, «ask always» asks with its hint
		await addFile(db, '2026-12', 'b.xlsx', statementB('2222', '09/01/2027'), boi);
		const q = preview(db, '2026-12');
		expect(row(q, 'סופר דוגמה')).toMatchObject({ where: 'month', categoryId: c.food });
		expect(row(q, 'מכולת השכונה 12').where).toBe('decide');
		expect(row(q, 'PAYPAL *STREAMFLIX')).toMatchObject({ where: 'decide', hint: c.subs });
	});

	it('a merchant of different kinds is taken apart: asked every time, each line answered alone', async () => {
		const { db, c, cardA } = setup();
		setCard(db, { card: '1111', accountId: cardA });
		await addFile(db, '2026-11', 'a.xlsx', statementA(), boi);
		const key = preview(db, '2026-11').rows.find((r) => r.merchant === 'חנות ניסיון')!.key;
		decide(db, '2026-11', { key, categoryId: c.misc, always: true });
		decide(db, '2026-11', { key, categoryId: null, always: false, ask: true });
		let p = preview(db, '2026-11');
		const lines = p.rows.filter((r) => r.merchant === 'חנות ניסיון');
		expect(lines.length).toBeGreaterThan(1);
		expect(lines.every((r) => r.where === 'decide' && r.ask && r.categoryId === null)).toBe(true);
		setRow(db, '2026-11', { id: lines[0].id, categoryId: c.gifts });
		p = preview(db, '2026-11');
		expect(p.rows.find((r) => r.id === lines[0].id)).toMatchObject({ where: 'month', categoryId: c.gifts });
		expect(p.rows.find((r) => r.id === lines[1].id)).toMatchObject({ where: 'decide' });
	});

	it('a written line mapped again: this record alone, or always — the rule and every line of the merchant here', async () => {
		const { db, c, cardA } = setup();
		setCard(db, { card: '1111', accountId: cardA });
		await addFile(db, '2026-11', 'a.xlsx', statementA(), boi);
		for (const key of new Set(preview(db, '2026-11').rows.map((r) => r.key))) decide(db, '2026-11', { key, categoryId: c.misc, always: true });
		write(db, '2026-11');
		const lines = () => preview(db, '2026-11').rows.filter((r) => r.merchant === 'חנות ניסיון');
		const [one, two] = lines();
		expect([one.where, two.where]).toEqual(['written', 'written']);
		const catOf = (expenseId: number | null) => listExpenses(db, '2026-11').find((e) => e.id === expenseId)!.categoryId;
		// a mistake about one line: its record moves, the other and the rule stay
		expect(remap(db, '2026-11', { id: one.id, categoryId: c.gifts })).toBe(1);
		expect(catOf(one.expenseId)).toBe(c.gifts);
		expect(catOf(two.expenseId)).toBe(c.misc);
		expect(lines().map((r) => r.categoryId)).toEqual([c.gifts, c.misc]);
		// another mapping for always: the rule changes, every record of the merchant follows
		expect(remap(db, '2026-11', { id: two.id, categoryId: c.home, always: true })).toBe(2);
		expect([catOf(one.expenseId), catOf(two.expenseId)]).toEqual([c.home, c.home]);
		expect(db.prepare('select category_id as c from merchant_rules where key = ?').get(one.key)).toEqual({ c: c.home });
		// a record moved in the journal shows its new category here too
		moveExpenses(db, [one.expenseId], c.food);
		expect(lines()[0].categoryId).toBe(c.food);
		expect(() => remap(db, '2026-11', { id: one.id, categoryId: 999 })).toThrow(InputError);
		closeMonth(db, '2026-11');
		expect(() => remap(db, '2026-11', { id: one.id, categoryId: c.misc })).toThrow(InputError);
	});

	it('the balance takes the cards\' bills from the statements: a line made or set, one already right or two of a card left alone', async () => {
		const { db, b } = setup();
		setCard(db, { card: '2222', name: 'Карта Б', personId: b.id });
		await addFile(db, '2026-11', 'b.xlsx', statementB('2222', '10/12/2026'), boi);
		const [bill] = cardBills(db, '2026-11');
		expect(bill).toMatchObject({ card: '2222', personId: b.id });
		expect(bill.amount).toBe(preview(db, '2026-11').cards[0].total);
		const cards = () => monthLines(db, '2026-11').filter((l) => l.section === 'cards');
		expect(takeBills(db, '2026-11')).toBe(1);
		expect(cards()).toMatchObject([{ accountId: bill.accountId, personId: b.id, label: 'Карта Б', amount: bill.amount }]);
		expect(takeBills(db, '2026-11')).toBe(0);
		editLine(db, cards()[0].id, { expr: '100' });
		expect(takeBills(db, '2026-11', bill.accountId)).toBe(1);
		expect(cards()[0].amount).toBe(bill.amount);
		const second = addLine(db, { month: '2026-11', personId: b.id, section: 'cards', label: 'Карта Б, вторая', expr: '5' });
		db.prepare('update lines set account_id = ? where id = ?').run(bill.accountId, second.id);
		editLine(db, cards()[0].id, { expr: '100' });
		expect(takeBills(db, '2026-11')).toBe(0);
	});

	it('a card\'s bill against the records of the month: every line of the difference with its reason', async () => {
		const { db, b, c } = setup();
		setCard(db, { card: '2222', name: 'Карта Б', personId: b.id });
		await addFile(db, '2026-11', 'b.xlsx', statementB('2222', '10/12/2026'), boi);
		for (const key of ['רהיטי בדיה', 'מכולת השכונה', 'paypal · streamflix', 'העברה ב bit בנ · דני', 'סופר דוגמה', 'audible'])
			decide(db, '2026-11', { key, categoryId: c.food, always: true });
		decideMany(db, '2026-11', { skip: true, items: [{ key: 'cloudy', ids: preview(db, '2026-11').rows.filter((r) => r.merchant === 'CLOUDY').map((r) => r.id) }] });
		write(db, '2026-11');
		const recs = () => listExpenses(db, '2026-11').filter((e) => e.card === '2222').reduce((n, e) => n + e.amount, 0);
		const sum = (g: { lines: { amount: number }[] }) => g.lines.reduce((n, l) => n + l.amount, 0);
		let [g] = billGaps(db, '2026-11');
		expect(g).toMatchObject({ card: '2222', personId: b.id, name: 'Карта Б', bill: preview(db, '2026-11').cards[0].total });
		expect(g.lines.map((l) => l.why)).toContain('skipped');
		expect(g.bill - recs()).toBe(sum(g));
		// a record moved to another month and one edited: both explained, the sum still holds
		const [one, two] = listExpenses(db, '2026-11').filter((e) => e.card === '2222');
		db.prepare('update expenses set month = ? where id = ?').run('2026-12', one.id);
		db.prepare('update expenses set amount = amount + 500 where id = ?').run(two.id);
		[g] = billGaps(db, '2026-11');
		expect(g.lines.find((l) => l.why === 'moved')).toMatchObject({ month: '2026-12', amount: one.amount });
		expect(g.lines.find((l) => l.why === 'edited')).toMatchObject({ amount: -500 });
		expect(g.bill - recs()).toBe(sum(g));
		expect(billGaps(db, 'bad')).toEqual([]);
	});

	it('several merchants at once: one category, a rule for each; an «ask always» one — for these lines only; or all skipped', async () => {
		const { db, b, c } = setup();
		setCard(db, { card: '2222', name: 'Карта Б', personId: b.id });
		await addFile(db, '2026-11', 'b.xlsx', statementB('2222', '10/12/2026'), boi);
		decide(db, '2026-11', { key: 'paypal · streamflix', categoryId: c.subs, always: false, ask: true });
		let p = preview(db, '2026-11');
		const ids = (m: string) => p.rows.filter((r) => r.merchant === m).map((r) => r.id);
		decideMany(db, '2026-11', {
			categoryId: c.food,
			items: [
				{ key: 'סופר דוגמה', ids: ids('סופר דוגמה') },
				{ key: 'מכולת השכונה', ids: ids('מכולת השכונה 12') },
				{ key: 'paypal · streamflix', ids: ids('PAYPAL *STREAMFLIX'), ask: true }
			]
		});
		p = preview(db, '2026-11');
		expect(row(p, 'סופר דוגמה')).toMatchObject({ where: 'month', categoryId: c.food, how: 'exact' });
		expect(row(p, 'מכולת השכונה 12')).toMatchObject({ where: 'month', categoryId: c.food, how: 'exact' });
		expect(row(p, 'PAYPAL *STREAMFLIX')).toMatchObject({ where: 'month', categoryId: c.food, how: 'own', ask: true });
		decideMany(db, '2026-11', { skip: true, items: [{ key: 'cloudy', ids: ids('CLOUDY') }] });
		expect(where(preview(db, '2026-11'), 'CLOUDY')).toEqual(['skipped']);
		expect(() => decideMany(db, '2026-11', { items: [{ key: 'audible', ids: [] }] })).toThrow(InputError);
		expect(() => decideMany(db, '2026-11', { categoryId: c.food, items: [] })).toThrow(InputError);
	});

	it('written: records of the month with the facts; a deal in parts puts its next payments into their months; undone as a whole', async () => {
		const { db, b, c } = setup();
		setCard(db, { card: '2222', name: 'Карта Б', personId: b.id });
		await addFile(db, '2026-11', 'b.xlsx', statementB('2222', '10/12/2026'), boi);
		for (const [key, cat] of [['רהיטי בדיה', c.home], ['מכולת השכונה', c.food], ['paypal · streamflix', c.subs], ['העברה ב bit בנ · דני', c.gifts], ['סופר דוגמה', c.food], ['cloudy', c.subs], ['audible', c.subs]] as const)
			decide(db, '2026-11', { key, categoryId: cat, always: true });
		let p = preview(db, '2026-11');
		expect(p.counts).toEqual({ month: 7, zero: 1 });
		const parts = row(p, 'רהיטי בדיה');
		expect(parts.futures).toEqual([
			{ month: '2026-12', n: 4, amount: 20000 },
			{ month: '2027-01', n: 5, amount: 20000 },
			{ month: '2027-02', n: 6, amount: 20000 }
		]);
		const done = write(db, '2026-11');
		expect(done).toEqual({ written: 7, sum: 153100 + 3700 + 3330 });
		const spent = listExpenses(db, '2026-11');
		expect(spent).toHaveLength(7);
		expect(spent.find((e) => e.note?.startsWith('רהיטי'))).toMatchObject({ categoryId: c.home, personId: b.id, amount: 20000, note: 'רהיטי בדיה · 3/6' });
		// the journal knows a statement's card; records picked move to another category at once, the facts follow
		expect(spent[0]).toMatchObject({ card: '2222', cardName: 'Карта Б' });
		const gifts = spent.filter((e) => e.categoryId === c.subs).map((e) => e.id);
		moveExpenses(db, gifts, c.misc);
		expect(listExpenses(db, '2026-11').filter((e) => e.categoryId === c.misc).map((e) => e.id).sort()).toEqual([...gifts].sort());
		expect(db.prepare('select fact from category_months where category_id = ? and person_id = ? and month = ?').get(c.subs, b.id, '2026-11')).toBeUndefined();
		expect(() => moveExpenses(db, [], c.misc)).toThrow(InputError);
		expect((db.prepare('select fact from category_months where category_id = ? and person_id = ? and month = ?').get(c.food, b.id, '2026-11') as { fact: number }).fact).toBe(6100 + 102500);
		expect(db.prepare(`select month, part_n as n from expected_payments where status = 'open' order by month`).all()).toEqual([
			{ month: '2026-12', n: 4 },
			{ month: '2027-01', n: 5 },
			{ month: '2027-02', n: 6 }
		]);
		p = preview(db, '2026-11');
		expect(p.counts).toEqual({ written: 7, zero: 1 });
		// December: a payment of another number than expected is a conflict; the 4th one closes what was expected
		await addFile(db, '2026-12', 'wrong.xlsx', statementB('2222', '09/01/2027', 3), boi);
		expect(row(preview(db, '2026-12'), 'רהיטי בדיה')).toMatchObject({ where: 'conflict', conflict: { kind: 'part', expected: 4 } });
		undo(db, '2026-12');
		await addFile(db, '2026-12', 'b.xlsx', statementB('2222', '09/01/2027', 4), boi);
		const d = row(preview(db, '2026-12'), 'רהיטי בדיה');
		expect(d).toMatchObject({ where: 'month', conflict: null, futures: [] });
		expect(d.expected).not.toBeNull();
		write(db, '2026-12');
		expect(db.prepare(`select part_n as n, status from expected_payments where month = '2026-12'`).get()).toEqual({ n: 4, status: 'paid' });
		undo(db, '2026-12');
		expect(db.prepare(`select status from expected_payments where month = '2026-12'`).get()).toEqual({ status: 'open' });
		// undone: the records leave, the facts follow, the payments it expected leave the months to come
		undo(db, '2026-11', false);
		expect(listExpenses(db, '2026-11')).toEqual([]);
		expect(db.prepare('select fact from category_months where category_id = ? and month = ?').get(c.food, '2026-11')).toBeUndefined();
		expect(db.prepare('select count(*) as n from expected_payments').get()).toEqual({ n: 0 });
		expect(db.prepare('select count(*) as n from merchant_rules').get()).toEqual({ n: 0 });
		expect(preview(db, '2026-11').importId).toBeNull();
	});

	it('conflicts: a possible double of a typed record, a standing order twice, a foreign charge without a rate', async () => {
		const { db, a, c, cardA } = setup();
		setCard(db, { card: '3333', accountId: cardA });
		saveExpense(db, { month: '2026-11', date: '2026-11-17', categoryId: c.food, personId: a.id, amountExpr: '1005' });
		await addFile(db, '2026-11', 'c.xlsx', statementC(), offline);
		for (const [key, cat] of [['חשמל דוגמה', c.bills], ['ביטוח בדיה', c.bills], ['מכולת השכונה', c.food]] as const) decide(db, '2026-11', { key, categoryId: cat, always: true });
		let p = preview(db, '2026-11');
		// the bill of Dec 10 closes November
		expect(p.rows.every((r) => r.suggested === '2026-11')).toBe(true);
		expect(row(p, 'מכולת השכונה 7')).toMatchObject({ where: 'conflict', conflict: { kind: 'dup', expense: { amount: 100500 } } });
		expect(row(p, 'חשמל דוגמה')).toMatchObject({ where: 'repeat', repeat: { prev: null, changed: false } });
		setRow(db, '2026-11', { id: row(p, 'מכולת השכונה 7').id, decision: 'skip' });
		expect(where(preview(db, '2026-11'), 'מכולת השכונה 7')).toEqual(['skipped']);
		// no rate: the line asks for one
		const { db: db2, b } = setup();
		setCard(db2, { card: '2222', name: 'Б', personId: b.id });
		await addFile(db2, '2026-11', 'b.xlsx', statementB('2222', '10/12/2026'), offline);
		const cloudy = row(preview(db2, '2026-11'), 'CLOUDY');
		expect(cloudy).toMatchObject({ where: 'conflict', amount: null, conflict: { kind: 'rate' } });
		setRow(db2, '2026-11', { id: cloudy.id, rate: 3.5 });
		expect(row(preview(db2, '2026-11'), 'CLOUDY')).toMatchObject({ amount: 3500, where: 'decide' });
	});

	it('a closed month takes nothing', async () => {
		const { db } = setup();
		closeMonth(db, '2026-11');
		await expect(addFile(db, '2026-11', 'a.xlsx', statementA(), offline)).rejects.toThrow(InputError);
	});
});
