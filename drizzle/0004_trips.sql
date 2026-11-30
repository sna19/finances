CREATE TABLE `trip_articles` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`trip_id` integer NOT NULL,
	`name` text NOT NULL,
	`plan_expr` text,
	`plan` integer,
	`sort_order` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`trip_id`) REFERENCES `trips`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `trip_articles_trip` ON `trip_articles` (`trip_id`);--> statement-breakpoint
CREATE TABLE `trip_facts` (
	`article_id` integer NOT NULL,
	`person_id` integer NOT NULL,
	`ils_expr` text,
	`ils` integer,
	`cur_expr` text,
	`cur` integer,
	PRIMARY KEY(`article_id`, `person_id`),
	FOREIGN KEY (`article_id`) REFERENCES `trip_articles`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `trips` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`month` text NOT NULL,
	`currency` text DEFAULT 'EUR' NOT NULL,
	`rate` real DEFAULT 0 NOT NULL,
	`note` text,
	`goal_id` integer,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
);
