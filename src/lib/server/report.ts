import type Database from 'better-sqlite3';
import type { MonthCell } from '../report.js';
import { listPeople } from './budget.js';
import { listCategories } from './frame.js';

/** Everything the report by months needs: the people, their categories (archived too) and every month's numbers */
export function getReport(db: Database.Database) {
	const cells = db.prepare('select category_id as categoryId, person_id as personId, month, plan, fact from category_months order by month').all() as MonthCell[];
	return { people: listPeople(db), categories: listCategories(db), cells };
}
