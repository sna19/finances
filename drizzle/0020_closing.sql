ALTER TABLE `expenses` ADD `line_id` integer;--> statement-breakpoint
ALTER TABLE `lines` ADD `category_id` integer;--> statement-breakpoint
ALTER TABLE `lines` ADD `no_link` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `month_states` ADD `close_step` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `month_states` ADD `close_data` text;