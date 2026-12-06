/**
 * The diary, apart from the database (5.12.2026): what an entry is and what is shown of it. The same on the server
 * and on the screen.
 */
export const DIARY_KINDS = ['note', 'review', 'check', 'decide'] as const;
export type DiaryKind = (typeof DIARY_KINDS)[number];
/** something to come back to: it stays open until it is marked done */
export const isTask = (kind: string) => kind !== 'note';

export const SUBJECT_TYPES = ['category', 'expense', 'goal', 'month'] as const;
export type SubjectType = (typeof SUBJECT_TYPES)[number];
/**
 * «category:12» → { type: 'category', ref: '12' }; anything else — null. A category or a group may name the month it
 * was marked in (6.12.2026): «category:12@2026-11» → { …, month: '2026-11' }.
 */
export function parseSubject(s: unknown): { type: SubjectType; ref: string; month?: string } | null {
	const m = typeof s === 'string' ? /^(category|expense|goal|month):([0-9]{1,9}|[0-9]{4}-[0-9]{2})(?:@([0-9]{4}-(?:0[1-9]|1[0-2])))?$/.exec(s) : null;
	if (!m) return null;
	const type = m[1] as SubjectType;
	if ((type === 'month') !== /^\d{4}-\d{2}$/.test(m[2])) return null;
	if (m[3] && type !== 'category') return null;
	return m[3] ? { type, ref: m[2], month: m[3] } : { type, ref: m[2] };
}

/**
 * What a mark is called — the same words on the server (what is kept with the entry) and on the screen (the
 * composer's «О чём»), so that the diary says what the expense was, of which category and group (the owner
 * 6.12.2026: «там будут мои пару слов, а также что за расход, какой категории и группы»).
 */
/** whole shekels with a non-breaking space between the thousands: a label, not a number to count with */
export const labelSum = (agorot: number) => String(Math.round(agorot / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0');
export const catPath = (name: string, parent: string | null | undefined) => (parent ? `${parent} › ${name}` : name);
/** «2026-11» → «11.2026» */
export const labelMonth = (m: string) => `${m.slice(5, 7)}.${m.slice(0, 4)}`;
export const categoryLabel = (name: string, parent: string | null | undefined, month?: string | null) => (month ? `${catPath(name, parent)} · ${labelMonth(month)}` : catPath(name, parent));
export function expenseLabel(e: { note: string | null; amount: number; date: string }, category: string, parent: string | null | undefined, person?: string | null) {
	const path = catPath(category, parent);
	return [e.note || path, labelSum(e.amount), `${e.date.slice(8, 10)}.${e.date.slice(5, 7)}`, e.note ? path : null, person || null].filter(Boolean).join(' · ');
}
/** an expense's mark, from what the screen has of it */
export function expenseMark(e: { id: number; note: string | null; amount: number; date: string; categoryId: number; personId: number }, categories: { id: number; name: string; parentId: number | null }[], people: { id: number; name: string }[]) {
	const c = categories.find((x) => x.id === e.categoryId);
	const parent = c?.parentId != null ? categories.find((x) => x.id === c.parentId)?.name : null;
	return { subjects: [`expense:${e.id}`], label: expenseLabel(e, c?.name ?? '', parent, people.find((p) => p.id === e.personId)?.name), personId: e.personId };
}
/** the subject a category or a group is marked with in a month */
export const categorySubject = (id: number, month: string) => `category:${id}@${month}`;

export interface DiaryEntry {
	id: number;
	createdAt: string;
	updatedAt: string | null;
	personId: number | null;
	kind: DiaryKind;
	/** safe HTML of a few plain tags */
	body: string;
	subject: string | null;
	/** the subject's name now (or as it was written, if the thing is gone) and where it leads; `gone` — it is no more */
	subjectLabel: string | null;
	subjectHref: string | null;
	subjectGone: boolean;
	parentId: number | null;
	doneAt: string | null;
	archivedAt: string | null;
	/** a thread's answers, the oldest first (an answer has none) */
	answers: DiaryEntry[];
	/** the thread's last word: where it stands in the feed */
	lastAt: string;
}
