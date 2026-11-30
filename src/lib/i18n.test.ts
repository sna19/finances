import { describe, expect, it } from 'vitest';
import { DICT } from './i18n.svelte.js';

describe('two languages', () => {
	it('every word of the interface is there in Russian and in Hebrew', () => {
		for (const [k, [ru, he]] of Object.entries(DICT)) {
			expect(ru.trim().length, `${k} ru`).toBeGreaterThan(0);
			expect(he.trim().length, `${k} he`).toBeGreaterThan(0);
			if (!['line.to'].includes(k)) expect(/[֐-׿]/.test(he), `${k}: Hebrew text`).toBe(true);
			expect(/[֐-׿]/.test(ru), `${k}: no Hebrew in Russian`).toBe(false);
		}
	});
});
