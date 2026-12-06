import { error, json } from '@sveltejs/kit';
import { getSqlite } from '#lib/server/db.js';
import { InputError, listPeople } from '#lib/server/budget.js';
import { archiveEntry, deleteEntry, listDiary, openCount, openSubjects, saveEntry, setDone, subjectNow, type DiaryFilter } from '#lib/server/diary.js';

const filterOf = (p: URLSearchParams | Record<string, unknown>): DiaryFilter => {
	const get = (k: string) => (p instanceof URLSearchParams ? p.get(k) : (p[k] as string | undefined)) ?? null;
	return { q: get('q'), kind: get('kind') || null, open: get('open') === '1', subject: get('subject') || null, archived: get('archived') === '1' };
};
const view = (f: DiaryFilter) => {
	const db = getSqlite();
	return {
		entries: listDiary(db, f),
		open: openCount(db),
		people: listPeople(db),
		// what an entry can be about, to choose from: the groups and their categories, the open future expenses
		categories: db.prepare('select id, parent_id as parentId, is_group as isGroup, name from categories where archived_at is null order by sort_order, id').all(),
		goals: db.prepare('select id, name from goals where done_at is null order by sort_order, id').all()
	};
};

/** GET ?q=&kind=&open=1&subject=&archived=1 — the diary's threads; ?label=expense:12 — what a subject is called; ?flags=1 — what is marked and waits */
export function GET({ url }) {
	const label = url.searchParams.get('label');
	if (label) return json(subjectNow(getSqlite(), label));
	if (url.searchParams.get('flags') === '1') return json(openSubjects(getSqlite()));
	return json(view(filterOf(url.searchParams)));
}

/** POST { action: save | done | archive | delete, …, filter } — answers with the diary again, by the same filter */
export async function POST({ request }) {
	const b = await request.json().catch(() => null);
	if (!b || typeof b.action !== 'string') error(400, 'expected { action, … }');
	const db = getSqlite();
	try {
		if (b.action === 'save') saveEntry(db, b);
		else if (b.action === 'done') setDone(db, b.id, b.done !== false);
		else if (b.action === 'archive') archiveEntry(db, b.id, b.on !== false);
		else if (b.action === 'delete') deleteEntry(db, b.id);
		else error(400, 'unknown action');
		return json(view(filterOf((b.filter ?? {}) as Record<string, unknown>)));
	} catch (e) {
		if (e instanceof InputError) error(400, e.message);
		throw e;
	}
}
