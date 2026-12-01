-- One tree of categories for the family (2.12.2026). Until now each person kept a tree of their own; the two trees
-- become one: categories that bear the same name in the same place (a group, or a category inside the same group)
-- are one category, the rest stay as they are. What each person planned and spent stays theirs: the numbers of a
-- month are now kept by category AND person.
-- With foreign keys on, a table that still has rows pointing at it cannot be dropped and made again: the numbers
-- are moved aside first, the tree is rebuilt, and the numbers come back under the categories that stayed.
CREATE TABLE `__cat_map` AS
SELECT c.id AS old_id,
       (SELECT min(g.id) FROM categories g
         WHERE g.parent_id IS NULL AND g.is_group = c.is_group AND lower(trim(g.name)) = lower(trim(c.name))) AS new_id
  FROM categories c WHERE c.parent_id IS NULL;
--> statement-breakpoint
INSERT INTO `__cat_map`
SELECT c.id,
       (SELECT min(x.id) FROM categories x JOIN `__cat_map` px ON px.old_id = x.parent_id
         WHERE px.new_id = pm.new_id AND x.is_group = c.is_group AND lower(trim(x.name)) = lower(trim(c.name)))
  FROM categories c JOIN `__cat_map` pm ON pm.old_id = c.parent_id
 WHERE c.parent_id IS NOT NULL;
--> statement-breakpoint
-- a category whose group is gone keeps itself
INSERT INTO `__cat_map` SELECT c.id, c.id FROM categories c WHERE c.id NOT IN (SELECT old_id FROM `__cat_map`);
--> statement-breakpoint
-- two categories of one person that became one: their numbers add up, their typed sums are joined
CREATE TABLE `__cm` AS
SELECT m.new_id AS category_id, c.person_id AS person_id, cm.month AS month,
       CASE WHEN count(*) = 1 THEN max(cm.plan_expr) WHEN count(cm.plan_expr) = count(cm.plan) THEN group_concat(cm.plan_expr, '+') ELSE NULL END AS plan_expr,
       CASE WHEN count(cm.plan) = 0 THEN NULL ELSE sum(cm.plan) END AS plan,
       CASE WHEN count(*) = 1 THEN max(cm.fact_expr) WHEN count(cm.fact_expr) = count(cm.fact) THEN group_concat(cm.fact_expr, '+') ELSE NULL END AS fact_expr,
       CASE WHEN count(cm.fact) = 0 THEN NULL ELSE sum(cm.fact) END AS fact,
       max(cm.updated_at) AS updated_at
  FROM category_months cm JOIN categories c ON c.id = cm.category_id JOIN `__cat_map` m ON m.old_id = c.id
 GROUP BY m.new_id, c.person_id, cm.month;
--> statement-breakpoint
DROP TABLE `category_months`;
--> statement-breakpoint
UPDATE goals SET category_id = (SELECT new_id FROM `__cat_map` WHERE old_id = goals.category_id) WHERE category_id IS NOT NULL;
--> statement-breakpoint
UPDATE plan_items SET category_id = (SELECT new_id FROM `__cat_map` WHERE old_id = plan_items.category_id) WHERE category_id IS NOT NULL;
--> statement-breakpoint
CREATE TABLE `__new_categories` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`parent_id` integer,
	`is_group` integer DEFAULT false NOT NULL,
	`name` text NOT NULL,
	`shared` integer DEFAULT false NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`archived_at` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
);
--> statement-breakpoint
-- the one that stays: shared if any of the merged was, in the archive only if all of them were
INSERT INTO `__new_categories` (id, parent_id, is_group, name, shared, sort_order, archived_at, created_at)
SELECT c.id, (SELECT new_id FROM `__cat_map` WHERE old_id = c.parent_id), c.is_group, c.name,
       (SELECT max(o.shared) FROM categories o JOIN `__cat_map` m ON m.old_id = o.id WHERE m.new_id = c.id),
       c.sort_order,
       CASE WHEN (SELECT count(*) FROM categories o JOIN `__cat_map` m ON m.old_id = o.id WHERE m.new_id = c.id AND o.archived_at IS NULL) > 0 THEN NULL ELSE c.archived_at END,
       c.created_at
  FROM categories c WHERE c.id IN (SELECT new_id FROM `__cat_map`);
--> statement-breakpoint
DROP TABLE `categories`;
--> statement-breakpoint
ALTER TABLE `__new_categories` RENAME TO `categories`;
--> statement-breakpoint
CREATE INDEX `categories_parent` ON `categories` (`parent_id`);
--> statement-breakpoint
CREATE TABLE `category_months` (
	`category_id` integer NOT NULL,
	`person_id` integer NOT NULL,
	`month` text NOT NULL,
	`plan_expr` text,
	`plan` integer,
	`fact_expr` text,
	`fact` integer,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	PRIMARY KEY(`category_id`, `person_id`, `month`),
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
INSERT INTO `category_months` (category_id, person_id, month, plan_expr, plan, fact_expr, fact, updated_at)
SELECT category_id, person_id, month, plan_expr, plan, fact_expr, fact, updated_at FROM `__cm`;
--> statement-breakpoint
CREATE INDEX `category_months_month` ON `category_months` (`month`);
--> statement-breakpoint
DROP TABLE `__cm`;
--> statement-breakpoint
DROP TABLE `__cat_map`;
