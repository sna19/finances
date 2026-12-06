import { describe, expect, it } from 'vitest';
import { categoryLabel, expenseLabel, expenseMark, parseSubject } from '../diary.js';
import { openDb } from './db.js';
import { InputError, listPeople } from './budget.js';
import { archiveEntry, deleteEntry, listDiary, openCount, openSubjects, saveEntry, setDone, subjectNow } from './diary.js';
import { saveGoal } from './goals.js';
import { saveCategory } from './frame.js';
import { saveExpense } from './expenses.js';

describe('the diary', () => {
	it('a subject is a thing of the budget or nothing', () => {
		expect(parseSubject('category:12')).toEqual({ type: 'category', ref: '12' });
		expect(parseSubject('month:2026-12')).toEqual({ type: 'month', ref: '2026-12' });
		expect(parseSubject('month:12')).toBeNull();
		expect(parseSubject('goal:2026-12')).toBeNull();
		expect(parseSubject('trip:1')).toBeNull();
		expect(parseSubject(null)).toBeNull();
		// a category or a group marked in a month
		expect(parseSubject('category:12@2026-11')).toEqual({ type: 'category', ref: '12', month: '2026-11' });
		expect(parseSubject('category:12@2026-13')).toBeNull();
		expect(parseSubject('expense:12@2026-11')).toBeNull();
	});

	it('an entry, what it is about, a thread, what waits, the archive', () => {
		const { sqlite: db } = openDb(':memory:');
		const [a] = listPeople(db);
		const goal = saveGoal(db, { personId: a.id, name: 'Диван', kind: 'someday', amountExpr: '4000' });
		expect(() => saveEntry(db, { body: '  ' })).toThrow(InputError);
		expect(() => saveEntry(db, { body: 'x', kind: 'todo' })).toThrow(InputError);
		expect(() => saveEntry(db, { body: 'x', subject: 'goal:999' })).toThrow(InputError);
		const note = saveEntry(db, { body: '<p>Просто <b>мысль</b><script>x</script></p>', personId: a.id });
		const task = saveEntry(db, { body: 'Нужен ли он нам в этом году?', kind: 'decide', subject: `goal:${goal}` });
		expect(subjectNow(db, `goal:${goal}`)).toEqual({ label: 'Диван · 4\u00a0000', href: '/future' });
		// an answer continues the thread — and an answer to it stays in the same one
		const ans = saveEntry(db, { body: 'Посмотрели цены: дороже', parentId: task });
		saveEntry(db, { body: 'Ждём распродажу', parentId: ans });
		const list = listDiary(db);
		expect(list.map((e) => [e.id, e.kind, e.answers.length])).toEqual([[task, 'decide', 2], [note, 'note', 0]]);
		expect(list[1].body).toBe('<p>Просто <b>мысль</b>x</p>');
		expect(list[0]).toMatchObject({ subject: `goal:${goal}`, subjectLabel: 'Диван · 4\u00a0000', subjectHref: '/future', subjectGone: false });
		// what waits; done — and open again
		expect(openCount(db)).toBe(1);
		expect(listDiary(db, { open: true }).map((e) => e.id)).toEqual([task]);
		setDone(db, task, true);
		expect(openCount(db)).toBe(0);
		expect(listDiary(db, { open: true })).toEqual([]);
		setDone(db, task, false);
		// found by a word of the thread or of the subject; by the kind; by the subject
		expect(listDiary(db, { q: 'распродаж' }).map((e) => e.id)).toEqual([task]);
		expect(listDiary(db, { q: 'диван' }).map((e) => e.id)).toEqual([task]);
		expect(listDiary(db, { kind: 'note' }).map((e) => e.id)).toEqual([note]);
		expect(listDiary(db, { subject: `goal:${goal}` }).map((e) => e.id)).toEqual([task]);
		// edited: the words change, the time of the change is kept
		saveEntry(db, { id: note, body: 'Мысль, уточнённая', kind: 'check' });
		expect(listDiary(db).find((e) => e.id === note)).toMatchObject({ kind: 'check', body: 'Мысль, уточнённая' });
		expect(listDiary(db).find((e) => e.id === note)!.updatedAt).toBeTruthy();
		// the thing is gone: the entry keeps the name it had
		db.prepare('delete from goals where id = ?').run(goal);
		expect(listDiary(db).find((e) => e.id === task)).toMatchObject({ subjectLabel: 'Диван · 4\u00a0000', subjectHref: null, subjectGone: true });
		// the archive takes the thread whole; only what is archived can be deleted
		expect(() => deleteEntry(db, task)).toThrow(InputError);
		archiveEntry(db, task, true);
		expect(listDiary(db).map((e) => e.id)).toEqual([note]);
		expect(listDiary(db, { archived: true }).find((e) => e.id === task)!.answers).toHaveLength(2);
		archiveEntry(db, task, false);
		expect(listDiary(db)).toHaveLength(2);
		archiveEntry(db, task, true);
		deleteEntry(db, task);
		expect(db.prepare('select count(*) as n from diary_entries').get()).toEqual({ n: 1 });
	});

	it('a mark «to deal with»: what the expense was, of which category and group; what waits by subject', () => {
		const { sqlite: db } = openDb(':memory:');
		const [a] = listPeople(db);
		const car = saveCategory(db, { isGroup: true, name: 'Машина' });
		const fuel = saveCategory(db, { parentId: car, name: 'Топливо' });
		const id = saveExpense(db, { month: '2026-11', date: '2026-11-14', categoryId: fuel, personId: a.id, amountExpr: '1250', note: 'Заправка у дома' });
		const label = `Заправка у дома · 1\u00a0250 · 14.11 · Машина › Топливо · ${a.name}`;
		expect(subjectNow(db, `expense:${id}`)).toEqual({ label, href: '/categories?m=2026-11#journal' });
		// the screen calls it the same
		expect(expenseMark({ id, note: 'Заправка у дома', amount: 125000, date: '2026-11-14', categoryId: fuel, personId: a.id }, [{ id: car, name: 'Машина', parentId: null }, { id: fuel, name: 'Топливо', parentId: car }], [a])).toEqual({ subjects: [`expense:${id}`], label, personId: a.id });
		expect(expenseLabel({ note: null, amount: 9900, date: '2026-11-02' }, 'Топливо', 'Машина')).toBe('Машина › Топливо · 99 · 02.11');
		expect(subjectNow(db, `category:${fuel}@2026-11`)).toEqual({ label: 'Машина › Топливо · 11.2026', href: '/categories?m=2026-11' });
		expect(subjectNow(db, `category:${car}@2026-11`)).toEqual({ label: categoryLabel('Машина', null, '2026-11'), href: '/categories?m=2026-11' });
		// marks: the open tasks by subject; a note, an answer, what is done is not a mark
		const m1 = saveEntry(db, { body: 'Почему так дорого?', kind: 'check', subject: `expense:${id}` });
		saveEntry(db, { body: 'И ещё раз', kind: 'check', subject: `expense:${id}` });
		saveEntry(db, { body: 'Просто мысль', subject: `category:${car}@2026-11` });
		saveEntry(db, { body: 'Ответ', parentId: m1 });
		const g = saveEntry(db, { body: 'Сократить', kind: 'decide', subject: `category:${car}@2026-11` });
		expect(openSubjects(db)).toEqual({ [`expense:${id}`]: 2, [`category:${car}@2026-11`]: 1 });
		setDone(db, g, true);
		expect(openSubjects(db)).toEqual({ [`expense:${id}`]: 2 });
		expect(listDiary(db, { subject: `expense:${id}` })).toHaveLength(2);
		expect(listDiary(db, { subject: `expense:${id}` })[0].subjectLabel).toBe(label);
	});
});
