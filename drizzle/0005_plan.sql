CREATE TABLE `plan_items` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`month` text NOT NULL,
	`name` text DEFAULT '' NOT NULL,
	`amount_expr` text,
	`amount` integer,
	`who` text DEFAULT 'split' NOT NULL,
	`person_id` integer,
	`day` integer,
	`done` integer DEFAULT false NOT NULL,
	`repeat` integer DEFAULT false NOT NULL,
	`goal_id` integer,
	`note` text,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `plan_items_month` ON `plan_items` (`month`);