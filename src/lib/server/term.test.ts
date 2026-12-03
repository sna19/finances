import { describe, expect, it } from 'vitest';
import { cleanRich, richText } from '../rich.js';
import { spread, termApplies, termState } from '../term.js';
import { openDb } from './db.js';
import { InputError, listPeople } from './budget.js';
import { copyPlan, getFrame, listCategories, saveCategory, setCell } from './frame.js';

const P = { day: 10, naming: 'start' } as const;

describe('a category\'s term', () => {
	it('is far, then near — a month ahead and in its month — and stays over until it is answered', () => {
		// the month «November» runs 10.11–9.12; its warning covers December (10.12–9.01) too
		expect(termState(null, '2026-11', P, '2026-11-15')).toBe('none');
		expect(termState('2027-01-10', '2026-11', P, '2026-11-15')).toBe('far');
		expect(termState('2027-01-09', '2026-11', P, '2026-11-15')).toBe('near');
		expect(termState('2026-11-20', '2026-11', P, '2026-11-15')).toBe('near');
		expect(termState('2026-11-14', '2026-11', P, '2026-11-15')).toBe('over');
		// looked at from a later month the day has passed by then
		expect(termState('2026-12-20', '2027-03', P, '2026-11-15')).toBe('near');
		expect([termApplies('2026-12-20', '2026-11', P), termApplies('2026-12-20', '2026-12', P), termApplies('2026-12-20', '2027-02', P)]).toEqual([false, true, true]);
		expect(spread(10000, [3000, 1000])).toEqual([7500, 2500]);
		expect(spread(10001, [1, 1, 1])).toEqual([3335, 3333, 3333]);
		expect(spread(500, [0, 0])).toEqual([500, 0]);
	});

	it('a note keeps a few plain tags and nothing else', () => {
		expect(cleanRich('<b onclick="x()">да</b> <mark style="color:red">важно</mark><script>alert(1)</script><ul><li>раз</li></ul>')).toBe('<b>да</b> <mark>важно</mark>alert(1)<ul><li>раз</li></ul>');
		expect(cleanRich('<span style="background:yellow">a</span><br/><img src=x onerror=y> 2 < 3')).toBe('a<br> 2 &lt; 3');
		expect(cleanRich('<p><br></p> &nbsp; ')).toBeNull();
		expect(cleanRich(5)).toBeNull();
		expect(richText('<b>до</b> марта<br>звонить')).toBe('до марта звонить');
	});

	it('is kept on the category, and the months from its day on are planned at the new price', () => {
		const { sqlite: db } = openDb(':memory:');
		const [a, b] = listPeople(db);
		const books = saveCategory(db, { name: 'Книги' });
		const net = saveCategory(db, { name: 'Интернет' });
		const grp = saveCategory(db, { isGroup: true, name: 'Подписки' });
		saveCategory(db, { id: books, term: { date: '2026-12-20', what: 'заканчивается скидка', afterExpr: '60', note: '<b>позвонить</b><script>x</script>' } });
		expect(listCategories(db).find((c) => c.id === books)).toMatchObject({ termDate: '2026-12-20', termWhat: 'заканчивается скидка', termAfter: 6000, termAfterExpr: '60', termNote: '<b>позвонить</b>x' });
		expect(() => saveCategory(db, { id: books, term: { date: 'скоро' } })).toThrow(InputError);
		expect(() => saveCategory(db, { id: books, term: { date: '2026-12-20', afterExpr: 'x' } })).toThrow(InputError);
		expect(() => saveCategory(db, { id: grp, term: { date: '2026-12-20' } })).toThrow(InputError);
		// 30 a month at the discount, paid by the two as 20 and 10; the calendar month, so December holds the day
		setCell(db, { month: '2026-11', categoryId: books, personId: a.id, planExpr: '20' });
		setCell(db, { month: '2026-11', categoryId: books, personId: b.id, planExpr: '10' });
		setCell(db, { month: '2026-11', categoryId: net, personId: a.id, planExpr: '100' });
		copyPlan(db, '2026-12');
		const plans = (m: string) => getFrame(db, m).cells.map((c) => [c.categoryId, c.personId, c.plan]);
		expect(plans('2026-12')).toEqual([[books, a.id, 4000], [books, b.id, 2000], [net, a.id, 10000]]);
		// a month before the day keeps the old price
		copyPlan(db, '2026-10', undefined, '2026-11');
		expect(plans('2026-10')).toEqual([[books, a.id, 2000], [books, b.id, 1000], [net, a.id, 10000]]);
		// taken off
		saveCategory(db, { id: books, term: null });
		expect(listCategories(db).find((c) => c.id === books)).toMatchObject({ termDate: null, termAfter: null, termNote: null });
	});
});
