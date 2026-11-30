CREATE TABLE `goals` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`person_id` integer NOT NULL,
	`name` text NOT NULL,
	`kind` text NOT NULL,
	`due` text NOT NULL,
	`amount_expr` text,
	`amount` integer NOT NULL,
	`saved_expr` text,
	`saved` integer DEFAULT 0 NOT NULL,
	`saved_month` text,
	`paid_through` text,
	`note` text,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`done_at` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `goals_person` ON `goals` (`person_id`);