import { describe, expect, it } from 'vitest';
import { dueIn, frameBalance, nextDueMonth, personFrame, STARTER } from '../frame.js';
import { openDb } from './db.js';
import { listComments, setComment } from './comments.js';
import { addLine, deleteLine, editLine, InputError, listPeople } from './budget.js';
import { copyPlan, getFrame, listCategories, mergeCategories, orderCategories, removeCategories, saveCategory, seedCategories, setCell, setTagCell, splitPlan } from './frame.js';
import { getReport } from './report.js';
import { movePlan } from './planMove.js';

function setup() {
	const { sqlite: db } = openDb(':memory:');
	const [a, b] = listPeople(db);
	return { db, a, b };
}
const M = '2026-10';

describe('categories', () => {
	it('one tree for the family: groups with categories, and categories outside groups; each person\'s numbers are their own', () => {
		const { db, a, b } = setup();
		const car = saveCategory(db, { isGroup: true, name: 'Машина' });
		const fuel = saveCategory(db, { parentId: car, name: 'Топливо' });
		const park = saveCategory(db, { parentId: car, name: 'Парковка' });
		const food = saveCategory(db, { name: 'Еда' });
		expect(() => saveCategory(db, { parentId: fuel, name: 'В категорию' })).toThrow(InputError);
		expect(() => saveCategory(db, { parentId: car, isGroup: true, name: 'Группа в группе' })).toThrow(InputError);
		expect(() => saveCategory(db, { name: ' ' })).toThrow(InputError);
		expect(() => setCell(db, { personId: a.id, month: M, categoryId: car, planExpr: '100' })).toThrow(InputError);
		expect(() => setCell(db, { month: M, categoryId: fuel, planExpr: '100' })).toThrow(InputError);
		saveCategory(db, { id: park, move: 'up' });
		// both see the same tree
		for (const p of [a, b]) expect(personFrame(p.id, listCategories(db), []).groups.map((g) => [g.group?.name ?? null, g.rows.map((r) => r.cat.name)])).toEqual([['Машина', ['Парковка', 'Топливо']], [null, ['Еда']]]);
		// and each keeps their own numbers in it
		setCell(db, { personId: a.id, month: M, categoryId: fuel, factExpr: '300' });
		setCell(db, { personId: b.id, month: M, categoryId: fuel, factExpr: '120' });
		const cells = getFrame(db, M).cells;
		expect(personFrame(a.id, listCategories(db), cells).fact).toBe(30000);
		expect(personFrame(b.id, listCategories(db), cells).fact).toBe(12000);
		// moved out of the group, it stands alone after it
		saveCategory(db, { id: fuel, parentId: null });
		expect(personFrame(a.id, listCategories(db), []).groups.map((g) => g.group?.name ?? null)).toEqual(['Машина', null]);
		expect(food).toBeGreaterThan(0);
	});

	it('two categories become one: everybody\'s numbers add up month by month, what pointed at one points at the other', () => {
		const { db, a, b } = setup();
		const food = saveCategory(db, { name: 'Еда' });
		const twin = saveCategory(db, { name: 'Продукты' });
		const group = saveCategory(db, { isGroup: true, name: 'Дом' });
		setCell(db, { personId: a.id, month: M, categoryId: food, planExpr: '1000', factExpr: '300+200' });
		setCell(db, { personId: a.id, month: M, categoryId: twin, factExpr: '150' });
		setCell(db, { personId: b.id, month: M, categoryId: twin, factExpr: '80' });
		setCell(db, { personId: b.id, month: '2026-11', categoryId: twin, planExpr: '90' });
		db.prepare(`insert into goals (person_id, name, kind, due, amount, category_id) values (?, 'x', 'yearly', '02', 100, ?)`).run(a.id, twin);
		expect(() => mergeCategories(db, twin, twin)).toThrow(InputError);
		expect(() => mergeCategories(db, twin, group)).toThrow(InputError);
		expect(mergeCategories(db, twin, food)).toBe(food);
		expect(listCategories(db).map((c) => c.name)).toEqual(['Еда', 'Дом']);
		expect(getFrame(db, M).cells.sort((x, y) => x.personId - y.personId)).toEqual([
			{ categoryId: food, personId: a.id, planExpr: '1000', plan: 100000, factExpr: '300+200+150', fact: 65000, paid: false, off: false },
			{ categoryId: food, personId: b.id, planExpr: null, plan: null, factExpr: '80', fact: 8000, paid: false, off: false }
		]);
		expect(getFrame(db, '2026-11').cells).toEqual([{ categoryId: food, personId: b.id, planExpr: '90', plan: 9000, factExpr: null, fact: null, paid: false, off: false }]);
		expect((db.prepare('select category_id as c from goals').get() as { c: number }).c).toBe(food);
	});

	it('a comment stands on a number by its key; an empty text removes it; it follows a merged category', () => {
		const { db, a } = setup();
		const food = saveCategory(db, { name: 'Еда' });
		const twin = saveCategory(db, { name: 'Продукты' });
		const key = (c: number) => `cell:${c}:${a.id}:${M}:fact`;
		expect(setComment(db, key(twin), '  гости  ')).toBe('гости');
		expect(setComment(db, key(food), 'праздник')).toBe('праздник');
		expect(listComments(db)).toEqual({ [key(twin)]: 'гости', [key(food)]: 'праздник' });
		expect(() => setComment(db, 'lines:1', 'x')).toThrow(InputError);
		// a category itself carries a comment too, one for all months
		setComment(db, `cat:${twin}`, 'договор до марта');
		mergeCategories(db, twin, food);
		expect(listComments(db)).toEqual({ [key(food)]: 'праздник\nгости', [`cat:${food}`]: 'договор до марта' });
		expect(setComment(db, key(food), '')).toBeNull();
		expect(setComment(db, `cat:${food}`, '')).toBeNull();
		expect(listComments(db)).toEqual({});
	});

	it('a drag puts neighbours in a new order without touching the other levels', () => {
		const { db, a } = setup();
		const car = saveCategory(db, { isGroup: true, name: 'Машина' });
		const [x, y, z] = ['А', 'Б', 'В'].map((name) => saveCategory(db, { parentId: car, name }));
		const home = saveCategory(db, { isGroup: true, name: 'Дом' });
		orderCategories(db, [z, x, y]);
		orderCategories(db, [home, car]);
		expect(personFrame(a.id, listCategories(db), []).groups.map((g) => [g.group?.name, g.rows.map((r) => r.cat.name)])).toEqual([['Дом', []], ['Машина', ['В', 'А', 'Б']]]);
		expect(() => orderCategories(db, [x, home])).toThrow(InputError);
		expect(() => orderCategories(db, [])).toThrow(InputError);
	});

	it('several removed at once: the empty are deleted, those with numbers go to the archive; a group goes with its own', () => {
		const { db, a } = setup();
		const car = saveCategory(db, { isGroup: true, name: 'Машина' });
		const fuel = saveCategory(db, { parentId: car, name: 'Топливо' });
		const wash = saveCategory(db, { parentId: car, name: 'Мойка' });
		const junk = saveCategory(db, { isGroup: true, name: 'Лишнее' });
		const j1 = saveCategory(db, { parentId: junk, name: 'Пустая' });
		const loose = saveCategory(db, { name: 'Одна' });
		setCell(db, { personId: a.id, month: M, categoryId: fuel, factExpr: '100' });
		expect(removeCategories(db, [car, junk, loose])).toEqual({ deleted: 3, archived: 1 });
		const left = listCategories(db);
		expect(left.map((c) => [c.name, c.archived])).toEqual([['Машина', true], ['Топливо', true]]);
		expect(left.some((c) => [wash, j1, junk, loose].includes(c.id))).toBe(false);
		// the numbers stay in their month
		expect(getFrame(db, M).cells).toHaveLength(1);
		expect(removeCategories(db, [999])).toEqual({ deleted: 0, archived: 0 });
	});

	it('the usual tree to start from, in the language of the screen; only for a family without categories', () => {
		const { db } = setup();
		expect(seedCategories(db, 'he')).toBe(STARTER.reduce((n, g) => n + g.items.length, 0));
		expect(listCategories(db).find((c) => c.isGroup)!.name).toBe('משק בית');
		expect(() => seedCategories(db, 'ru')).toThrow(InputError);
	});
});

describe('the frame of a month', () => {
	it('plan and fact as typed sums; what is left, the running fact, group and person totals', () => {
		const { db, a, b } = setup();
		const car = saveCategory(db, { isGroup: true, name: 'Машина' });
		const fuel = saveCategory(db, { parentId: car, name: 'Топливо' });
		const park = saveCategory(db, { parentId: car, name: 'Парковка' });
		const gifts = saveCategory(db, { name: 'Подарки' });
		setCell(db, { personId: a.id, month: M, categoryId: fuel, planExpr: '700', factExpr: '330+300' });
		setCell(db, { personId: a.id, month: M, categoryId: park, planExpr: '100', factExpr: '57.5+141.71' });
		setCell(db, { personId: a.id, month: M, categoryId: gifts, factExpr: '200' });
		expect(() => setCell(db, { personId: a.id, month: M, categoryId: fuel, factExpr: 'abc' })).toThrow(InputError);
		const f = personFrame(a.id, listCategories(db), getFrame(db, M).cells);
		expect(f.groups[0]).toMatchObject({ plan: 80000, fact: 82921 });
		expect(f.groups[0].rows.map((r) => [r.cat.name, r.plan, r.fact, r.left, r.runningFact])).toEqual([['Топливо', 70000, 63000, 7000, 63000], ['Парковка', 10000, 19921, -9921, 82921]]);
		expect(f).toMatchObject({ plan: 80000, fact: 102921 });
		// against the month's balance: the income to give out, the charges to sort
		addLine(db, { month: M, personId: a.id, section: 'income', label: 'Зарплата', expr: '1000' });
		addLine(db, { month: M, personId: a.id, section: 'cards', label: 'Карта', expr: '1100' });
		// the month's incomes come by name: the balance's own lines
		expect(getFrame(db, M).incomes.map((l) => [l.label, l.amount])).toEqual([['Зарплата', 100000]]);
		const money = getFrame(db, M).money.find((m) => m.personId === a.id)!;
		expect(money).toEqual({ personId: a.id, income: 100000, received: 0, passed: 0, charged: 110000, settled: 0, future: 0, covers: [] });
		// money already on the common account: a line that adds may be marked, one that spends may not
		const kept = addLine(db, { month: M, personId: b.id, section: 'start', label: 'Отложено на общем', expr: '250' });
		editLine(db, kept.id, { covers: true });
		expect(getFrame(db, M).money.find((m) => m.personId === b.id)!.covers).toEqual([{ label: 'Отложено на общем', amount: 25000 }]);
		const card = addLine(db, { month: M, personId: b.id, section: 'cards', label: 'Карта', expr: '50' });
		expect(editLine(db, card.id, { covers: true }).covers).toBe(false);
		expect(editLine(db, kept.id, { section: 'other', id: kept.id }).covers).toBe(false);
		deleteLine(db, kept.id);
		deleteLine(db, card.id);
		// his part of a tax put into the account of the other, which paid it: passed by him, received by the other
		const tax = addLine(db, { month: M, personId: a.id, section: 'other', label: 'Налог, моя часть', expr: '300', transferTo: b.id });
		const both = getFrame(db, M).money;
		expect(both.find((m) => m.personId === a.id)).toMatchObject({ passed: 30000, received: 0, charged: 110000 });
		expect(both.find((m) => m.personId === b.id)).toMatchObject({ passed: 0, received: 30000, income: 30000 });
		deleteLine(db, tax.id);
		expect(frameBalance(f, money.income, money.charged)).toEqual({ income: 100000, plan: 80000, free: 20000, fact: 102921, left: -22921, charged: 110000, unsorted: 7079 });
		// emptied: the row goes
		setCell(db, { personId: a.id, month: M, categoryId: gifts, factExpr: '' });
		expect(getFrame(db, M).cells.map((c) => c.categoryId).sort()).toEqual([fuel, park].sort());
	});

	it('paid once in several months: off between its months; the plan comes from the last time, only when it is due', () => {
		const { db, a } = setup();
		const water = saveCategory(db, { name: 'Вода' });
		const food = saveCategory(db, { name: 'Еда' });
		saveCategory(db, { id: water, every: 2, anchor: M });
		const c = listCategories(db).find((x) => x.id === water)!;
		expect([M, '2026-11', '2026-12', '2026-08', '2027-02'].map((m) => dueIn(c, m))).toEqual([true, false, true, true, true]);
		expect(nextDueMonth(c, '2026-11')).toBe('2026-12');
		expect(dueIn({ every: 12, anchor: '2026-03' }, '2027-03')).toBe(true);
		expect(dueIn({ every: 12, anchor: '2026-03' }, '2026-10')).toBe(false);
		setCell(db, { personId: a.id, month: M, categoryId: water, planExpr: '400' });
		setCell(db, { personId: a.id, month: M, categoryId: food, planExpr: '3000' });
		// November: the monthly one comes, the two-monthly one is off
		expect(copyPlan(db, '2026-11')).toBe(1);
		expect(getFrame(db, '2026-11').cells.map((x) => x.categoryId)).toEqual([food]);
		// December: it is due again and takes October's plan, though November had none
		expect(copyPlan(db, '2026-12')).toBe(2);
		expect(getFrame(db, '2026-12').cells.find((x) => x.categoryId === water)).toMatchObject({ plan: 40000, planExpr: '400' });
		expect(() => saveCategory(db, { id: water, every: 5 })).toThrow(InputError);
		saveCategory(db, { id: water, every: 1 });
		expect(listCategories(db).find((x) => x.id === water)).toMatchObject({ every: 1, anchor: null });
	});

	it('a category\'s month by tag: parts under the category, kept by their tag; the report gathers them', () => {
		const { db, a, b } = setup();
		const care = saveCategory(db, { name: 'Обслуживание' });
		const fuel = saveCategory(db, { name: 'Топливо' });
		setCell(db, { personId: a.id, month: M, categoryId: care, factExpr: '2000' });
		expect(setTagCell(db, { personId: a.id, month: M, categoryId: care, tag: '#Киа', factExpr: '700+500' })).toMatchObject({ fact: 120000, factExpr: '700+500' });
		setTagCell(db, { personId: a.id, month: M, categoryId: care, tag: 'шкода', factExpr: '300', planExpr: '400' });
		setTagCell(db, { personId: b.id, month: '2026-11', categoryId: care, tag: 'киа', factExpr: '90' });
		const f = getFrame(db, M);
		expect(f.tags.map((t) => t.name).sort()).toEqual(['Киа', 'шкода']);
		expect(f.tagCells).toHaveLength(2);
		// a category that carries the tag itself counts whole, where no part of it is written
		saveCategory(db, { id: fuel, tags: ['киа'] });
		setCell(db, { personId: a.id, month: M, categoryId: fuel, factExpr: '600' });
		const kia = f.tags.find((t) => t.name === 'Киа')!.id;
		const sum = (m: string) => getReport(db).tagCells.filter((c) => c.tagId === kia && c.month === m).reduce((n, c) => n + (c.fact ?? 0), 0);
		expect(sum(M)).toBe(120000 + 60000);
		expect(sum('2026-11')).toBe(9000);
		// emptied — the part is gone, and a tag nothing carries goes with it
		expect(setTagCell(db, { personId: a.id, month: M, categoryId: care, tag: 'шкода', factExpr: '', planExpr: '' })).toBeNull();
		expect(getFrame(db, M).tags.map((t) => t.name)).toEqual(['Киа']);
		expect(() => setTagCell(db, { personId: a.id, month: M, categoryId: care, tag: 'два слова', factExpr: '1' })).toThrow(InputError);
	});

	it('switched off for a month: the sum is kept and not counted, and goes on switched off until switched on', () => {
		const { db, a } = setup();
		const power = saveCategory(db, { name: 'Свет' });
		const food = saveCategory(db, { name: 'Еда' });
		setCell(db, { personId: a.id, month: M, categoryId: power, planExpr: '800' });
		setCell(db, { personId: a.id, month: M, categoryId: food, planExpr: '3000' });
		expect(setCell(db, { personId: a.id, month: M, categoryId: power, off: true })).toMatchObject({ off: true, plan: 80000 });
		expect(personFrame(a.id, listCategories(db), getFrame(db, M).cells).plan).toBe(300000);
		copyPlan(db, '2026-11');
		const nov = getFrame(db, '2026-11').cells.find((c) => c.categoryId === power)!;
		expect(nov).toMatchObject({ plan: 80000, off: true });
		setCell(db, { personId: a.id, month: '2026-11', categoryId: power, off: false });
		expect(personFrame(a.id, listCategories(db), getFrame(db, '2026-11').cells).plan).toBe(380000);
	});

	it('the tick «paid» fills the fact with the plan; halves; tags on a category', () => {
		const { db, a, b } = setup();
		const water = saveCategory(db, { name: 'Вода' });
		setCell(db, { personId: a.id, month: M, categoryId: water, planExpr: '300+101' });
		expect(setCell(db, { personId: a.id, month: M, categoryId: water, paid: true })).toMatchObject({ paid: true, fact: 40100, factExpr: '300+101' });
		// a fact already typed stays; the tick taken off does not erase it
		setCell(db, { personId: a.id, month: M, categoryId: water, factExpr: '390' });
		expect(setCell(db, { personId: a.id, month: M, categoryId: water, paid: false })).toMatchObject({ paid: false, fact: 39000 });
		splitPlan(db, water, M);
		expect(getFrame(db, M).cells.map((c) => [c.personId, c.plan]).sort()).toEqual([[a.id, 20050], [b.id, 20050]]);
		expect(() => splitPlan(db, water, '2026-11')).toThrow(InputError);
		saveCategory(db, { id: water, tags: ['дом', 'Вода2026'] });
		const f = getFrame(db, M);
		expect(f.tags.map((t) => t.name).sort()).toEqual(['Вода2026', 'дом']);
		expect(f.catTags[water]).toHaveLength(2);
	});

	it('the planner\'s payments move into the categories once: sums into the plan, names into its comment', () => {
		const { db, a, b } = setup();
		const car = saveCategory(db, { isGroup: true, name: 'Машина' });
		const ins = saveCategory(db, { parentId: car, name: 'Страховка' });
		setCell(db, { personId: a.id, month: M, categoryId: ins, planExpr: '100' });
		const add = db.prepare(`insert into plan_items (month, name, amount, who, person_id, share, category_id, done) values (?, ?, ?, ?, ?, ?, ?, ?)`);
		add.run(M, 'Каско', 320000, 'split', null, null, ins, 1);
		add.run(M, 'Шины', 180000, 'person', b.id, null, ins, 0);
		add.run(M, 'Подарок', 30000, 'none', null, null, null, 0);
		add.run(M, 'Мойка', 5000, 'person', a.id, null, car, 0);
		expect(movePlan(db)).toEqual({ moved: 2, loose: 2 });
		expect(movePlan(db)).toBeNull();
		const f = getFrame(db, M);
		const cell = (c: number, p: number) => f.cells.find((x) => x.categoryId === c && x.personId === p);
		expect(cell(ins, a.id)).toMatchObject({ plan: 170000, planExpr: '100+1600' });
		expect(cell(ins, b.id)).toMatchObject({ plan: 340000, planExpr: '1600+1800', paid: false });
		const loose = f.categories.find((c) => c.name === 'תכנון')!;
		expect(cell(loose.id, a.id)).toMatchObject({ plan: 35000 });
		expect(listComments(db)[`cell:${ins}:${b.id}:${M}:plan`]).toBe('Каско 1600\nШины 1800');
		expect(listComments(db)[`cell:${loose.id}:${a.id}:${M}:plan`]).toContain('не разделено');
	});

	it('a new month takes the plan of the last one, not the fact; an archived category keeps its old months', () => {
		const { db, a } = setup();
		const fuel = saveCategory(db, { name: 'Топливо' });
		const old = saveCategory(db, { name: 'Старая' });
		setCell(db, { personId: a.id, month: M, categoryId: fuel, planExpr: '600+100', factExpr: '650' });
		setCell(db, { personId: a.id, month: M, categoryId: old, planExpr: '50', factExpr: '40' });
		saveCategory(db, { id: old, archived: true });
		expect(getFrame(db, '2026-11')).toMatchObject({ source: M, cells: [] });
		expect(copyPlan(db, '2026-11')).toBe(1);
		expect(getFrame(db, '2026-11').cells).toEqual([{ categoryId: fuel, personId: a.id, planExpr: '600+100', plan: 70000, factExpr: null, fact: null, paid: false, off: false }]);
		// a later month's plan can be taken into an earlier one: December's into October's neighbour, September
		setCell(db, { personId: a.id, month: '2026-12', categoryId: fuel, planExpr: '950' });
		expect(getFrame(db, '2026-09')).toMatchObject({ source: null, sourceNext: M });
		expect(copyPlan(db, '2026-09', undefined, '2026-12')).toBe(1);
		expect(getFrame(db, '2026-09').cells[0]).toMatchObject({ categoryId: fuel, plan: 95000 });
		// a month that already has a plan keeps it — unless asked to give way to the source
		expect(copyPlan(db, '2026-09', undefined, M)).toBe(0);
		expect(copyPlan(db, '2026-09', undefined, M, true)).toBe(1);
		expect(getFrame(db, '2026-09').cells[0]).toMatchObject({ plan: 70000, planExpr: '600+100' });
		expect(getFrame(db, '2026-09').planMonths).toEqual(['2026-12', '2026-11', M]);
		// a plan already typed this month is not overwritten
		setCell(db, { personId: a.id, month: '2026-11', categoryId: fuel, planExpr: '900' });
		expect(copyPlan(db, '2026-11')).toBe(0);
		const cats = listCategories(db);
		expect(personFrame(a.id, cats, getFrame(db, M).cells).groups[0].rows.map((r) => r.cat.name)).toEqual(['Топливо', 'Старая']);
		expect(personFrame(a.id, cats, getFrame(db, '2026-11').cells).groups[0].rows.map((r) => r.cat.name)).toEqual(['Топливо']);
	});
});
