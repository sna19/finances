ALTER TABLE `categories` ADD `every` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `categories` ADD `anchor` text;--> statement-breakpoint
ALTER TABLE `plan_items` ADD `every` integer DEFAULT 1 NOT NULL;