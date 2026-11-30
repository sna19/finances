/**
 * Stage 7 — a trip's budget, apart from the database: articles with a plan, what each person paid in shekels and
 * in the trip's currency, everything brought to shekels at the trip's rate.
 */
export interface Trip {
	id: number;
	name: string;
	month: string;
	currency: string;
	rate: number;
	note: string | null;
	goalId: number | null;
}
export interface Article {
	id: number;
	tripId: number;
	name: string;
	planExpr: string | null;
	plan: number | null;
	sortOrder: number;
}
export interface Fact {
	articleId: number;
	personId: number;
	ilsExpr: string | null;
	ils: number | null;
	curExpr: string | null;
	cur: number | null;
}

/** A paid sum in agorot: the shekels and the currency at the rate */
export const factValue = (f: Pick<Fact, 'ils' | 'cur'> | undefined, rate: number) => (f?.ils ?? 0) + Math.round((f?.cur ?? 0) * rate);

export interface TripRow {
	article: Article;
	plan: number;
	/** person → what they paid on it, in agorot */
	paid: Record<number, number>;
	fact: number;
	left: number;
}
export interface TripSummary {
	rows: TripRow[];
	plan: number;
	paid: Record<number, number>;
	fact: number;
	left: number;
	/** spent in the trip's currency, in hundredths of its unit */
	cur: number;
}

export function tripSummary(trip: Pick<Trip, 'rate'>, articles: Article[], facts: Fact[], personIds: number[]): TripSummary {
	const rows = [...articles]
		.sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id)
		.map((article) => {
			const paid = Object.fromEntries(personIds.map((p) => [p, factValue(facts.find((f) => f.articleId === article.id && f.personId === p), trip.rate)]));
			const fact = Object.values(paid).reduce((s, v) => s + v, 0);
			const plan = article.plan ?? 0;
			return { article, plan, paid, fact, left: plan - fact };
		});
	const ids = new Set(articles.map((a) => a.id));
	const plan = rows.reduce((s, r) => s + r.plan, 0);
	const fact = rows.reduce((s, r) => s + r.fact, 0);
	return {
		rows,
		plan,
		paid: Object.fromEntries(personIds.map((p) => [p, rows.reduce((s, r) => s + r.paid[p], 0)])),
		fact,
		left: plan - fact,
		cur: facts.filter((f) => ids.has(f.articleId)).reduce((s, f) => s + (f.cur ?? 0), 0)
	};
}

/** The usual articles of a trip to start from, [Russian, Hebrew] */
export const TRIP_ARTICLES: [string, string][] = [
	['Перелёт', 'טיסות'],
	['Отель', 'בית מלון'],
	['Машина', 'רכב'],
	['Транспорт', 'תחבורה ציבורית'],
	['Такси', 'מוניות'],
	['Связь', 'סלולר'],
	['Топливо', 'דלק'],
	['Страховка', 'ביטוח'],
	['Рестораны и кафе', 'מסעדות ובתי קפה'],
	['Еда', 'אוכל'],
	['Развлечения', 'אטרקציות'],
	['Покупки', 'קניות']
];
