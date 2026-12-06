CREATE TABLE `month_proposals` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`month` text NOT NULL,
	`kind` text NOT NULL,
	`key` text NOT NULL,
	`status` text NOT NULL,
	`data` text NOT NULL,
	`result` text,
	`decided_at` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `month_proposals_key` ON `month_proposals` (`month`,`kind`,`key`);