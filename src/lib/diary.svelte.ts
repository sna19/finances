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
	version: number;
}>({ open: false, id: null, parentId: null, kind: 'note', body: '', subject: null, label: null, personId: null, options: [], version: 0 });

export function openDiary(o: Partial<Pick<typeof diary, 'id' | 'parentId' | 'kind' | 'body' | 'subject' | 'label' | 'personId'>> = {}) {
	Object.assign(diary, { id: null, parentId: null, kind: 'note', body: '', subject: null, label: null, personId: null }, o, { open: true });
}
export const closeDiary = () => (diary.open = false);
