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
/** «category:12» → { type: 'category', ref: '12' }; anything else — null */
export function parseSubject(s: unknown): { type: SubjectType; ref: string } | null {
	const m = typeof s === 'string' ? /^(category|expense|goal|month):([0-9]{1,9}|[0-9]{4}-[0-9]{2})$/.exec(s) : null;
	if (!m) return null;
	const type = m[1] as SubjectType;
	return (type === 'month') === /^\d{4}-\d{2}$/.test(m[2]) ? { type, ref: m[2] } : null;
}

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
