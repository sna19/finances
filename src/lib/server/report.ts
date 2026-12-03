import type Database from 'better-sqlite3';
import type { MonthCell } from '../report.js';
import { listPeople } from './budget.js';
import { listCategories } from './frame.js';
import { listTags } from './tags.js';

/** Everything the report by months needs: the people, their categories (archived too) and every month's numbers */
export function getReport(db: Database.Database) {
	const cells = db.prepare('select category_id as categoryId, person_id as personId, month, plan, fact from category_months where cast(substr(month, 1, 4) as integer) >= 1000 order by month').all() as MonthCell[];
	// 3.12.2026: what stands under each tag, month by month — the parts written under a category, and the whole of a
	// category that carries the tag itself where no part of it was written
	const tagCells = db
		.prepare(
			`select tag_id as tagId, category_id as categoryId, person_id as personId, month, plan, fact from category_tag_months
			 union all
			 select l.tag_id, m.category_id, m.person_id, m.month, m.plan, m.fact from tag_links l join category_months m on m.category_id = l.ref_id
			  where l.kind = 'cat' and not exists (select 1 from category_tag_months t where t.category_id = m.category_id and t.person_id = m.person_id and t.month = m.month and t.tag_id = l.tag_id)
			 order by month`
		)
		.all() as { tagId: number; categoryId: number; personId: number; month: string; plan: number | null; fact: number | null }[];
	return { people: listPeople(db), categories: listCategories(db), cells, tags: listTags(db), tagCells };
}
