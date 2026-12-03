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

import { isTemplate, loadLevel, templateLoad } from '../template.js';
import { deleteTemplate, listTemplates, renameTemplate, saveTemplate } from './templates.js';
import { getReport } from './report.js';

describe('named benchmarks', () => {
	it('a benchmark is a month of its own: made of a month\'s plan, planned from, kept out of the real months', () => {
		const { sqlite: db } = openDb(':memory:');
		const [a, b] = listPeople(db);
		const food = saveCategory(db, { name: 'Еда' });
		const ins = saveCategory(db, { name: 'Страховка' });
		saveCategory(db, { id: ins, every: 12, anchor: '2026-02' });
		setCell(db, { month: '2026-11', categoryId: food, personId: a.id, planExpr: '1000', factExpr: '900' });
		setCell(db, { month: '2026-11', categoryId: food, personId: b.id, planExpr: '500' });
		const key = saveTemplate(db, '  Обычный месяц ', '2026-11');
		expect(isTemplate(key)).toBe(true);
		expect(listTemplates(db)).toEqual([{ key, name: 'Обычный месяц' }]);
		// the plan came, the fact did not
		expect(getFrame(db, key).cells.map((c) => [c.categoryId, c.personId, c.plan, c.fact])).toEqual([[food, a.id, 100000, null], [food, b.id, 50000, null]]);
		// it is edited as any month, and holds what is paid once a year too
		setCell(db, { month: key, categoryId: food, personId: a.id, planExpr: '1200' });
		setCell(db, { month: key, categoryId: ins, personId: a.id, planExpr: '2400' });
		// a month planned from it: the monthly categories always, the yearly one only in its month
		copyPlan(db, '2027-01', undefined, key);
		expect(getFrame(db, '2027-01').cells.map((c) => [c.categoryId, c.personId, c.plan])).toEqual([[food, a.id, 120000], [food, b.id, 50000]]);
		copyPlan(db, '2027-02', undefined, key);
		expect(getFrame(db, '2027-02').cells.map((c) => [c.categoryId, c.plan])).toEqual([[food, 120000], [food, 50000], [ins, 240000]]);
		// real months do not see it: not as a source by default, not in the list of months, not in the report
		const f = getFrame(db, '2026-12');
		expect([f.source, f.planMonths.includes(key), f.templates.length]).toEqual(['2026-11', false, 1]);
		expect(getReport(db).cells.some((c) => c.month === key)).toBe(false);
		// what an ordinary month costs by it, month by month
		const t = getFrame(db, key);
		expect([templateLoad(t.categories, t.cells, '2027-01', [a.id, b.id]), templateLoad(t.categories, t.cells, '2027-02', [a.id, b.id]), templateLoad(t.categories, t.cells, '2027-02', [b.id])]).toEqual([170000, 410000, 50000]);
		expect([loadLevel(0, 1000, 0), loadLevel(100, 1000, 0), loadLevel(300, 1000, 0), loadLevel(900, 1000, 0), loadLevel(50, 0, 100)].map((x) => Math.round(x * 100) / 100)).toEqual([0, 0.25, 0.75, 1, 0.5]);
		renameTemplate(db, key, 'Экономный');
		expect(listTemplates(db)[0].name).toBe('Экономный');
		expect(() => renameTemplate(db, '2026-11', 'x')).toThrow(InputError);
		expect(() => saveTemplate(db, ' ')).toThrow(InputError);
		deleteTemplate(db, key);
		expect(listTemplates(db)).toEqual([]);
		expect(getFrame(db, key).cells).toEqual([]);
		expect(saveTemplate(db, 'Пустой')).not.toBe(key);
	});
});
