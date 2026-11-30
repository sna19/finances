import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TOPICS } from './topics.js';

function sources(dir: string): string[] {
	return readdirSync(dir).flatMap((f) => {
		const p = join(dir, f);
		return statSync(p).isDirectory() ? sources(p) : f.endsWith('.svelte') ? [p] : [];
	});
}
const used = new Set<string>();
for (const f of sources(join(import.meta.dirname, '..', '..'))) for (const m of readFileSync(f, 'utf8').matchAll(/<HelpIcon[^>]*\btopic="([a-z.]+)"/g)) used.add(m[1]);

describe('the help of the blocks', () => {
	it('every «?» on a screen has its topic, and no topic is left without a place', () => {
		expect(used.size).toBeGreaterThan(10);
		expect([...used].filter((k) => !TOPICS[k])).toEqual([]);
		expect(Object.keys(TOPICS).filter((k) => !used.has(k))).toEqual([]);
	});
	it('every topic has its five parts in Russian and in Hebrew, with steps to do', () => {
		for (const [key, t] of Object.entries(TOPICS)) {
			for (const lang of ['ru', 'he'] as const) {
				const x = t[lang];
				for (const part of ['title', 'what', 'idea', 'remind', 'trap'] as const) expect(x[part].trim().length, `${key} ${lang} ${part}`).toBeGreaterThan(3);
				expect(x.how.length, `${key} ${lang}: steps`).toBeGreaterThanOrEqual(2);
				for (const step of x.how) expect(step.trim().length, `${key} ${lang}: a step`).toBeGreaterThan(8);
				const all = [x.title, x.what, x.idea, ...x.how, x.remind, x.trap].join(' ');
				expect(/[֐-׿]/.test(all), `${key} ${lang}: the language`).toBe(lang === 'he');
				if (lang === 'ru') expect(/[а-яё]/i.test(all), `${key}: Russian text`).toBe(true);
			}
			expect(t.he.how.length, `${key}: the same steps in both languages`).toBe(t.ru.how.length);
		}
	});
});
