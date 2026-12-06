import { samePrefix } from './keys.js';

/**
 * The rules «key → answer» (the spec, «Правила»): learnt once and kept, so each next import asks less. The engine
 * does not know what the answer is — a category here, a strategy or an account elsewhere.
 *
 * The search goes: a rule for this card → the exact key → a key that begins the same (issuers cut names differently).
 * Two rules on one level that answer differently are a conflict; a rule marked «ask always» answers with a hint only.
 */
export interface Rule<T> {
	id: number;
	key: string;
	/** the card the rule is for; null — any card */
	card: string | null;
	/** the answer; null — the rule keeps only a note, or asks every time */
	value: T | null;
	/** ask every time: the last answer is a hint */
	ask: boolean;
}

export type Match<T> =
	| { kind: 'rule'; rule: Rule<T>; how: 'card' | 'exact' | 'prefix' }
	| { kind: 'ask'; rule: Rule<T> }
	| { kind: 'conflict'; rules: Rule<T>[] }
	| { kind: 'none'; rule: Rule<T> | null };

export function matchRule<T>(rules: Rule<T>[], key: string, card: string | null, min = 6): Match<T> {
	const levels: [Rule<T>[], 'card' | 'exact' | 'prefix'][] = [
		[rules.filter((r) => r.card !== null && r.card === card && r.key === key), 'card'],
		[rules.filter((r) => r.card === null && r.key === key), 'exact'],
		[rules.filter((r) => (r.card === null || r.card === card) && r.key !== key && samePrefix(r.key, key, min)), 'prefix']
	];
	for (const [found, how] of levels) {
		if (!found.length) continue;
		const answering = found.filter((r) => r.value !== null || r.ask);
		if (!answering.length) {
			// a rule that keeps only a note: no answer on this level, the note goes with what comes
			const deeper = matchRule(
				rules.filter((r) => !found.includes(r)),
				key,
				card,
				min
			);
			return deeper.kind === 'none' ? { kind: 'none', rule: found[0] } : deeper;
		}
		const asking = answering.find((r) => r.ask);
		if (asking) return { kind: 'ask', rule: asking };
		const values = new Set(answering.map((r) => JSON.stringify(r.value)));
		if (values.size > 1) return { kind: 'conflict', rules: answering };
		// on the prefix level the longest shared key is the closest
		return { kind: 'rule', rule: [...answering].sort((a, b) => b.key.length - a.key.length)[0], how };
	}
	return { kind: 'none', rule: null };
}
