import { describe, expect, it } from 'vitest';
import type { Category } from './frame.js';
import { personReport, reportMonths, type MonthCell } from './report.js';

const cat = (id: number, name: string, over: Partial<Category> = {}): Category => ({ id, every: 1, anchor: null, parentId: null, isGroup: false, name, shared: false, sortOrder: id, archived: false, ...over });
const cats = [
	cat(1, 'Машина', { isGroup: true }),
	cat(2, 'Топливо', { parentId: 1 }),
	cat(3, 'Парковка', { parentId: 1 }),
	cat(4, 'Подарки'),
	cat(5, 'Старая группа', { isGroup: true, archived: true }),
	cat(6, 'Старое', { parentId: 5, archived: true }),
	cat(7, 'Чужое'),
	cat(8, 'Пустая', { parentId: 1 })
];
const cell = (categoryId: number, month: string, fact: number | null, plan: number | null = null, personId = 1): MonthCell => ({ categoryId, personId, month, fact, plan });
const cells = [cell(2, '2026-08', 60000, 70000), cell(2, '2026-09', 65000, 70000), cell(2, '2026-10', 63000, 70000), cell(3, '2026-10', 15000), cell(4, '2026-09', 20000), cell(6, '2025-01', 5000), cell(7, '2026-10', 99900, null, 2)];

describe('the report by months', () => {
	it('the months that carry numbers, the latest ones when asked', () => {
		expect(reportMonths(cells, null)).toEqual(['2025-01', '2026-08', '2026-09', '2026-10']);
		expect(reportMonths(cells, 2)).toEqual(['2026-09', '2026-10']);
		// a month that has only a plan is not a month of spending
		expect(reportMonths([...cells, cell(2, '2026-11', null, 70000)], 2)).toEqual(['2026-09', '2026-10']);
		expect(reportMonths([...cells, cell(2, '2026-11', null, 70000)], 2, 'plan')).toEqual(['2026-10', '2026-11']);
	});
	it('groups with the sum of their categories, the average over the months that have a number, the totals', () => {
		const months = reportMonths(cells, 3);
		const r = personReport(1, cats, cells, months, 'fact');
		expect(r.rows.map((x) => [x.name, x.isGroup, x.child, x.values, x.total, x.average])).toEqual([
			['Машина', true, false, [60000, 65000, 78000], 203000, 67667],
			['Топливо', false, true, [60000, 65000, 63000], 188000, 62667],
			['Парковка', false, true, [null, null, 15000], 15000, 15000],
			['Подарки', false, false, [null, 20000, null], 20000, 20000]
		]);
		expect(r).toMatchObject({ totals: [60000, 85000, 78000], total: 223000, average: 74333 });
		expect(personReport(1, cats, cells, months, 'plan').rows.map((x) => [x.name, x.total])).toEqual([['Машина', 210000], ['Топливо', 210000]]);
	});
	it('an archived category shows where it carries numbers, after the live tree', () => {
		const r = personReport(1, cats, cells, reportMonths(cells, null), 'fact');
		expect(r.rows.map((x) => x.name)).toEqual(['Машина', 'Топливо', 'Парковка', 'Подарки', 'Старая группа', 'Старое']);
		expect(r.rows.at(-1)).toMatchObject({ archived: true, values: [5000, null, null, null] });
	});
});
