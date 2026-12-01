import { describe, expect, it } from 'vitest';
import { budgetMonth, CALENDAR, isPeriod, periodOf } from './money.js';

const d = (s: string) => new Date(s + 'T12:00:00');

describe('the family\'s month starts on a day of its own', () => {
	it('named by the month it starts in: before the day it is still the last month', () => {
		const p = { day: 10, naming: 'start' as const };
		expect(budgetMonth(d('2026-12-02'), p)).toBe('2026-11');
		expect(budgetMonth(d('2026-12-10'), p)).toBe('2026-12');
		expect(budgetMonth(d('2027-01-09'), p)).toBe('2026-12');
		expect(periodOf('2026-12', p)).toEqual({ from: '2026-12-10', to: '2027-01-09' });
	});
	it('named by the month it ends in: from the day on it is already the next month', () => {
		const p = { day: 10, naming: 'end' as const };
		expect(budgetMonth(d('2026-12-02'), p)).toBe('2026-12');
		expect(budgetMonth(d('2026-12-10'), p)).toBe('2027-01');
		expect(periodOf('2026-12', p)).toEqual({ from: '2026-11-10', to: '2026-12-09' });
	});
	it('a start on the 1st is the calendar month, whatever the naming', () => {
		expect(budgetMonth(d('2026-12-02'))).toBe('2026-12');
		expect(budgetMonth(d('2026-12-31'), { day: 1, naming: 'end' })).toBe('2026-12');
		expect(periodOf('2026-02', CALENDAR)).toEqual({ from: '2026-02-01', to: '2026-02-28' });
		expect(periodOf('2026-12', { day: 1, naming: 'end' })).toEqual({ from: '2026-12-01', to: '2026-12-31' });
	});
	it('what a period is', () => {
		expect(isPeriod({ day: 10, naming: 'start' })).toBe(true);
		expect(isPeriod({ day: 31, naming: 'start' })).toBe(false);
		expect(isPeriod({ day: 10, naming: 'middle' })).toBe(false);
	});
});
