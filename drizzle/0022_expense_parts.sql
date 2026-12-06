CREATE TABLE `expense_parts` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`expense_id` integer NOT NULL,
	`for_person_id` integer,
	`other` text,
	`amount` integer NOT NULL,
	`returned` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`expense_id`) REFERENCES `expenses`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`for_person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `expense_parts_expense` ON `expense_parts` (`expense_id`);