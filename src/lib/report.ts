import type { Category } from './frame.js';

/**
 * Stage 3 — the report by months (the spreadsheet's «סיכום»), apart from the database: a person's groups and
 * categories down, the months across; what was spent or planned, the average and the total of the months shown.
 */
export interface MonthCell {
	categoryId: number;
	personId: number;
	month: string;
	plan: number | null;
	fact: number | null;
}
export type ReportValue = 'fact' | 'plan';
export interface ReportRow {
	id: number;
	name: string;
	/** a group's row carries the sum of its categories; they follow it with `child` */
	isGroup: boolean;
	child: boolean;
	/** the group's id, for a child row */
	parentId: number | null;
	archived: boolean;
	values: (number | null)[];
	total: number;
	/** over the months shown in which the row has a number */
	average: number;
}
export interface PersonReport {
	personId: number | null;
	rows: ReportRow[];
	totals: number[];
	total: number;
	average: number;
}

/** The months that carry the value asked for, oldest first; `last` keeps only the latest of them */
export function reportMonths(cells: MonthCell[], last: number | null, value: ReportValue = 'fact'): string[] {
	const all = [...new Set(cells.filter((c) => c[value]).map((c) => c.month))].sort();
	return last ? all.slice(-last) : all;
}

export function personReport(personId: number | null, cats: Category[], cells: MonthCell[], months: string[], value: ReportValue): PersonReport {
	const col = new Map(months.map((m, i) => [m, i]));
	const by = new Map<number, (number | null)[]>();
	for (const c of cells) {
		// null — the family: everybody's numbers of a category together
		if (personId !== null && c.personId !== personId) continue;
		const i = col.get(c.month);
		const v = c[value];
		if (i === undefined || !v) continue;
		const row = by.get(c.categoryId) ?? months.map(() => null);
		row[i] = (row[i] ?? 0) + v;
		by.set(c.categoryId, row);
	}
	const order = (a: Category, b: Category) => a.sortOrder - b.sortOrder || a.id - b.id;
	const mine = cats;
	const finish = (c: Category, values: (number | null)[], child: boolean): ReportRow => {
		const filled = values.filter((v): v is number => v !== null);
		const total = filled.reduce((s, v) => s + v, 0);
		return { id: c.id, name: c.name, isGroup: c.isGroup, child, parentId: child ? c.parentId : null, archived: c.archived, values, total, average: filled.length ? Math.round(total / filled.length) : 0 };
	};
	const rows: ReportRow[] = [];
	const totals = months.map(() => 0);
	// the live tree first, in its order; what is archived but carries numbers in these months — after it
	for (const c of [...mine.filter((x) => x.parentId === null && !x.archived).sort(order), ...mine.filter((x) => x.parentId === null && x.archived).sort(order)]) {
		if (!c.isGroup) {
			const v = by.get(c.id);
			if (v) rows.push(finish(c, v, false)), v.forEach((x, i) => (totals[i] += x ?? 0));
			continue;
		}
		const kids = mine.filter((x) => x.parentId === c.id && by.has(x.id)).sort((a, b) => Number(a.archived) - Number(b.archived) || order(a, b));
		if (!kids.length) continue;
		const sum = months.map((_, i) => {
			const vs = kids.map((k) => by.get(k.id)![i]).filter((v): v is number => v !== null);
			return vs.length ? vs.reduce((s, v) => s + v, 0) : null;
		});
		rows.push(finish(c, sum, false));
		sum.forEach((x, i) => (totals[i] += x ?? 0));
		for (const k of kids) rows.push(finish(k, by.get(k.id)!, true));
	}
	const total = totals.reduce((s, v) => s + v, 0);
	const used = totals.filter((v) => v).length;
	return { personId, rows, totals, total, average: used ? Math.round(total / used) : 0 };
}
