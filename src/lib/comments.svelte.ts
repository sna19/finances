import { api } from './ui.svelte.js';

/**
 * Comments on numbers, on the client: all of them come in one request (they are few and short) and stay for the
 * page's life; a comment written here is seen at once wherever its number stands.
 */
export const comments = $state<{ map: Record<string, string> }>({ map: {} });
let at = 0;

export async function loadComments(force = false) {
	if (!force && Date.now() - at < 60_000) return;
	at = Date.now();
	try {
		comments.map = await api('/api/comments');
	} catch {
		at = 0;
	}
}

export async function saveComment(key: string, text: string) {
	const r = await api('/api/comments', { key, text });
	if (r.text) comments.map[key] = r.text;
	else delete comments.map[key];
}

/** the comment of a category (or a group) itself: one for all months */
export const catKey = (categoryId: number) => `cat:${categoryId}`;

export const cellKey = (categoryId: number, personId: number, month: string, what: 'plan' | 'fact') => `cell:${categoryId}:${personId}:${month}:${what}`;
