import { describe, expect, it } from 'vitest';
import { count, DICT, i18n } from './i18n.svelte.js';

describe('two languages', () => {
	it('every word of the interface is there in Russian and in Hebrew', () => {
		for (const [k, [ru, he]] of Object.entries(DICT)) {
			expect(ru.trim().length, `${k} ru`).toBeGreaterThan(0);
			expect(he.trim().length, `${k} he`).toBeGreaterThan(0);
			if (!['line.to'].includes(k)) expect(/[֐-׿]/.test(he), `${k}: Hebrew text`).toBe(true);
			expect(/[֐-׿]/.test(ru), `${k}: no Hebrew in Russian`).toBe(false);
		}
	});
	it('a number takes its noun in the right form', () => {
		i18n.lang = 'ru';
		expect([1, 3, 5, 21, 12].map((n) => count(n, 'stm.ops'))).toEqual(['1 операция', '3 операции', '5 операций', '21 операция', '12 операций']);
		i18n.lang = 'he';
		expect([1, 2].map((n) => count(n, 'stm.ops'))).toEqual(['1 פעולה', '2 פעולות']);
		i18n.lang = 'ru';
	});
});
