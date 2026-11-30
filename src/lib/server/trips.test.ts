import { describe, expect, it } from 'vitest';
import { TRIP_ARTICLES, tripSummary } from '../trips.js';
import { openDb } from './db.js';
import { InputError, listPeople } from './budget.js';
import { deleteTrip, getTrip, listTrips, saveArticle, saveTrip, setFact } from './trips.js';

describe('a trip with a budget', () => {
	it('made with the usual articles; plan, shekels and currency at the trip\'s rate; totals by person', () => {
		const { sqlite: db } = openDb(':memory:');
		const [a, b] = listPeople(db);
		expect(() => saveTrip(db, { name: 'Рим', month: '2027' })).toThrow(InputError);
		const id = saveTrip(db, { name: 'Рим', month: '2027-08', currency: 'eur', rate: '3,5', lang: 'ru' });
		let t = getTrip(db, id);
		expect(t.trip).toMatchObject({ name: 'Рим', month: '2027-08', currency: 'EUR', rate: 3.5 });
		expect(t.articles.map((x) => x.name)).toEqual(TRIP_ARTICLES.map((x) => x[0]));
		const [flight, hotel] = t.articles;
		saveArticle(db, { id: flight.id, planExpr: '3000+3000' });
		saveArticle(db, { id: hotel.id, planExpr: '5000' });
		setFact(db, { articleId: flight.id, personId: a.id, ilsExpr: '5600' });
		// the hotel: 1000 shekels of a deposit and 900+300 euros on the spot; she paid 100 euros of city tax
		setFact(db, { articleId: hotel.id, personId: a.id, ilsExpr: '1000', curExpr: '900+300' });
		setFact(db, { articleId: hotel.id, personId: b.id, curExpr: '100' });
		expect(() => setFact(db, { articleId: hotel.id, personId: b.id, curExpr: 'abc' })).toThrow(InputError);
		const extra = saveArticle(db, { tripId: id, name: 'Сувениры' });
		t = getTrip(db, id);
		const s = tripSummary(t.trip, t.articles, t.facts, [a.id, b.id]);
		expect(s.rows.slice(0, 2).map((r) => [r.article.name, r.plan, r.paid[a.id], r.paid[b.id], r.fact, r.left])).toEqual([
			['Перелёт', 600000, 560000, 0, 560000, 40000],
			['Отель', 500000, 100000 + 420000, 35000, 555000, -55000]
		]);
		expect(s).toMatchObject({ plan: 1100000, fact: 1115000, left: -15000, cur: 130000, paid: { [a.id]: 1080000, [b.id]: 35000 } });
		// the rate changes what the currency is worth; an emptied fact goes; an article is removed with its facts
		saveTrip(db, { id, rate: 4 });
		expect(listTrips(db).trips[0]).toMatchObject({ plan: 1100000, fact: 560000 + 100000 + 480000 + 40000 });
		setFact(db, { articleId: hotel.id, personId: b.id, curExpr: '' });
		saveArticle(db, { id: extra, remove: true });
		saveArticle(db, { id: hotel.id, remove: true });
		expect(getTrip(db, id).facts).toHaveLength(1);
		deleteTrip(db, id);
		expect(listTrips(db).trips).toEqual([]);
	});
});
