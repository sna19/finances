import { describe, expect, it } from 'vitest';
import { dealsOf, splitPayments } from '../installments.js';
import { statementB } from '../import/fixtures.js';
import { openDb } from './db.js';
import { listPeople, setPeriod } from './budget.js';
import { monthCells, saveCategory } from './frame.js';
import { closeDeal, deleteExpense, listDeals, listExpenses, saveExpense } from './expenses.js';
import { addFile, decide, preview, write, type Fetch } from './statements.js';
import { setCard } from './statements.js';

const offline: Fetch = async () => {
	throw new Error('offline');
};

describe('deals in parts', () => {
	it('a purchase split: equal payments, the first takes what is left over', () => {
		expect(splitPayments(100000, 3)).toEqual([33334, 33333, 33333]);
		expect(splitPayments(120000, 6)).toEqual(Array(6).fill(20000));
		expect(splitPayments(0, 3)).toEqual([]);
		expect(dealsOf([])).toEqual([]);
	});

	it('written by hand: the first payment in the month, the rest waited for, in the plans; the list; deleted with its record', () => {
		const { sqlite: db } = openDb(':memory:');
		const [a] = listPeople(db);
		const home = saveCategory(db, { name: 'Дом' });
		const id = saveExpense(db, { month: '2026-11', date: '2026-11-20', categoryId: home, personId: a.id, amountExpr: '1000', note: 'Диван', installments: 3 });
		expect(listExpenses(db, '2026-11')[0]).toMatchObject({ amount: 33334, note: 'Диван · 1/3' });
		// the next months' plans hold the payments
		expect(monthCells(db, '2026-12').find((c) => c.categoryId === home)).toMatchObject({ expected: 33333, plan: 33333 });
		const [d] = listDeals(db, '2026-11');
		expect(d).toMatchObject({ merchant: 'Диван', manual: true, of: 3, total: 100000, paid: 1, left: 66666, last: '2027-01', next: { month: '2026-12', n: 2 } });
		expect(() => saveExpense(db, { month: '2026-11', date: '2026-11-20', categoryId: home, personId: a.id, amountExpr: '10', installments: 1 })).toThrow();
		// paid off early: nothing is waited for; the record deleted takes its open payments
		closeDeal(db, d.payments.map((p) => p.id));
		expect(listDeals(db, '2026-11')).toEqual([]);
		const id2 = saveExpense(db, { month: '2026-11', date: '2026-11-21', categoryId: home, personId: a.id, amountExpr: '600', installments: 2 });
		expect(listDeals(db, '2026-11')).toHaveLength(1);
		deleteExpense(db, id2);
		expect(listDeals(db, '2026-11')).toEqual([]);
		expect(id).toBeGreaterThan(0);
	});

	it('a statement knows a payment of a deal written by hand: it closes it, puts in nothing twice, and the deal takes its key', async () => {
		const { sqlite: db } = openDb(':memory:');
		setPeriod(db, { day: 10, naming: 'start' });
		const [, b] = listPeople(db);
		const home = saveCategory(db, { name: 'Дом' });
		setCard(db, { card: '2222', name: 'Карта Б', personId: b.id });
		// bought in September, written by hand in parts: 1 200 in 6 payments; this month — the 3rd
		saveExpense(db, { month: '2026-11', date: '2026-09-20', categoryId: home, personId: b.id, amountExpr: '1200', note: 'Мебель', installments: 6 });
		db.prepare(`update expected_payments set part_n = part_n + 2 where key like 'manual:%'`).run();
		db.prepare(`delete from expected_payments where part_n > 6`).run();
		await addFile(db, '2026-12', 'b.xlsx', statementB('2222', '09/01/2027', 4), offline);
		decide(db, '2026-12', { key: 'רהיטי בדיה', categoryId: home, always: true });
		// what the hand wrote for December is the 4th payment
		const r = preview(db, '2026-12').rows.find((x) => x.merchant === 'רהיטי בדיה')!;
		expect(r).toMatchObject({ where: 'month', conflict: null, futures: [] });
		expect(r.adopt).toMatch(/^manual:/);
		expect(r.expected).not.toBeNull();
		write(db, '2026-12');
		const [d] = listDeals(db, '2026-12');
		expect(d).toMatchObject({ card: '2222', manual: false, merchant: 'רהיטי בדיה', of: 6, paid: 4, left: 40000 });
		expect(db.prepare(`select count(*) as n from expected_payments`).get()).toEqual({ n: 3 });
	});
});
