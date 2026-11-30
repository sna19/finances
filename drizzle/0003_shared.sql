CREATE TABLE `settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL
);
--> statement-breakpoint
ALTER TABLE `categories` ADD `shared` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `lines` ADD `settles` integer DEFAULT false NOT NULL;