CREATE TABLE `expenses` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`month` text NOT NULL,
	`date` text NOT NULL,
	`category_id` integer NOT NULL,
	`person_id` integer NOT NULL,
	`amount_expr` text,
	`amount` integer NOT NULL,
	`note` text,
	`cash` integer DEFAULT false NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `expenses_month` ON `expenses` (`month`);--> statement-breakpoint
CREATE INDEX `expenses_category` ON `expenses` (`category_id`);--> statement-breakpoint
CREATE TABLE `month_states` (
	`month` text PRIMARY KEY NOT NULL,
	`approved_at` text,
	`closed_at` text,
	`note` text,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
);
--> statement-breakpoint
ALTER TABLE `category_months` ADD `plan0` integer;