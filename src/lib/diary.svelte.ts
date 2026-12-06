import type { DiaryKind } from './diary.js';

/**
 * The diary's composer, one for the whole app (5.12.2026): opened from the diary itself, from an expense's «⋯», from
 * a future expense — with what the entry is about already chosen. `version` grows when the diary changes: the
 * screens that show it read it again.
 */
export const diary = $state<{
	open: boolean;
	/** an entry being edited */
	id: number | null;
	/** an answer: the entry it continues */
	parentId: number | null;
	kind: DiaryKind;
	body: string;
	subject: string | null;
	label: string | null;
	personId: number | null;
	/** what an entry can be about, to choose from where it was not opened with a subject (the diary's screen fills it) */
	options: { group: string; items: { value: string; label: string }[] }[];
	/** opened by a mark: the words are written at once */
	focus: boolean;
	version: number;
}>({ open: false, id: null, parentId: null, kind: 'note', body: '', subject: null, label: null, personId: null, options: [], focus: false, version: 0 });

export function openDiary(o: Partial<Pick<typeof diary, 'id' | 'parentId' | 'kind' | 'body' | 'subject' | 'label' | 'personId' | 'focus'>> = {}) {
	Object.assign(diary, { id: null, parentId: null, kind: 'note', body: '', subject: null, label: null, personId: null, focus: false }, o, { open: true });
}

/**
 * What is marked and still waits, by subject (6.12.2026): read at first and whenever the diary changes, so that a
 * category, a group or an expense shows its mark on every screen.
 */
export const marks = $state<{ open: Record<string, number> }>({ open: {} });
export async function loadMarks() {
	try {
		const r = await fetch('/api/diary?flags=1');
		if (r.ok) marks.open = await r.json();
	} catch {
		// the marks are a hint: without the network they stay as they were
	}
}
/** a mark to write: a task «проверить» about the subject, the words at once */
export const markFor = (subject: string, label: string, personId: number | null = null) => openDiary({ kind: 'check', subject, label, personId, focus: true });
export const closeDiary = () => (diary.open = false);
