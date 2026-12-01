CREATE TABLE `category_tag_months` (
	`category_id` integer NOT NULL,
	`person_id` integer NOT NULL,
	`month` text NOT NULL,
	`tag_id` integer NOT NULL,
	`plan_expr` text,
	`plan` integer,
	`fact_expr` text,
	`fact` integer,
	PRIMARY KEY(`category_id`, `person_id`, `month`, `tag_id`),
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`tag_id`) REFERENCES `tags`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `category_tag_months_month` ON `category_tag_months` (`month`);