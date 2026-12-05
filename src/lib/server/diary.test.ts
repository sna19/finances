import { describe, expect, it } from 'vitest';
import { parseSubject } from '../diary.js';
import { openDb } from './db.js';
import { InputError, listPeople } from './budget.js';
import { archiveEntry, deleteEntry, listDiary, openCount, saveEntry, setDone, subjectNow } from './diary.js';
import { saveGoal } from './goals.js';

describe('the diary', () => {
	it('a subject is a thing of the budget or nothing', () => {
		expect(parseSubject('category:12')).toEqual({ type: 'category', ref: '12' });
		expect(parseSubject('month:2026-12')).toEqual({ type: 'month', ref: '2026-12' });
		expect(parseSubject('month:12')).toBeNull();
		expect(parseSubject('goal:2026-12')).toBeNull();
		expect(parseSubject('trip:1')).toBeNull();
		expect(parseSubject(null)).toBeNull();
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
});
