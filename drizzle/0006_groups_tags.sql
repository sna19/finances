CREATE TABLE `tag_links` (
	`tag_id` integer NOT NULL,
	`kind` text NOT NULL,
	`ref_id` integer NOT NULL,
	PRIMARY KEY(`tag_id`, `kind`, `ref_id`),
	FOREIGN KEY (`tag_id`) REFERENCES `tags`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `tag_links_ref` ON `tag_links` (`kind`,`ref_id`);--> statement-breakpoint
CREATE TABLE `tags` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
);
--> statement-breakpoint
ALTER TABLE `goals` ADD `category_id` integer;--> statement-breakpoint
ALTER TABLE `plan_items` ADD `share_expr` text;--> statement-breakpoint
ALTER TABLE `plan_items` ADD `share` integer;--> statement-breakpoint
ALTER TABLE `plan_items` ADD `category_id` integer;--> statement-breakpoint
CREATE UNIQUE INDEX `tags_name` ON `tags` (lower(`name`));
