CREATE TABLE `expected_payments` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`month` text NOT NULL,
	`category_id` integer NOT NULL,
	`person_id` integer NOT NULL,
	`card` text,
	`key` text NOT NULL,
	`merchant` text NOT NULL,
	`amount` integer NOT NULL,
	`part_n` integer NOT NULL,
	`part_of` integer NOT NULL,
	`part_total` integer,
	`import_id` integer,
	`status` text DEFAULT 'open' NOT NULL,
	`expense_id` integer,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `expected_month` ON `expected_payments` (`month`);--> statement-breakpoint
CREATE TABLE `fx_rates` (
	`currency` text NOT NULL,
	`date` text NOT NULL,
	`rate` real NOT NULL,
	PRIMARY KEY(`currency`, `date`)
);
--> statement-breakpoint
CREATE TABLE `import_formats` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`signature` text NOT NULL,
	`name` text,
	`format` text NOT NULL,
	`used_at` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `import_formats_signature_unique` ON `import_formats` (`signature`);--> statement-breakpoint
CREATE TABLE `import_rows` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`import_id` integer NOT NULL,
	`file` text NOT NULL,
	`sheet` text NOT NULL,
	`row` integer NOT NULL,
	`card` text,
	`date` text NOT NULL,
	`charged` text,
	`merchant` text NOT NULL,
	`key` text NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`amount` integer NOT NULL,
	`currency` text DEFAULT 'ILS' NOT NULL,
	`rate` real,
	`deal` integer,
	`deal_currency` text,
	`kind` text NOT NULL,
	`part_n` integer,
	`part_of` integer,
	`part_total` integer,
	`branch` text,
	`fingerprint` text NOT NULL,
	`category_id` integer,
	`month` text,
	`decision` text,
	`futures` integer DEFAULT true NOT NULL,
	`expense_id` integer,
	FOREIGN KEY (`import_id`) REFERENCES `imports`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `import_rows_import` ON `import_rows` (`import_id`);--> statement-breakpoint
CREATE INDEX `import_rows_fingerprint` ON `import_rows` (`fingerprint`);--> statement-breakpoint
CREATE INDEX `import_rows_key` ON `import_rows` (`key`);--> statement-breakpoint
CREATE TABLE `imports` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`month` text NOT NULL,
	`files` text DEFAULT '[]' NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`written_at` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `imports_month_unique` ON `imports` (`month`);--> statement-breakpoint
CREATE TABLE `issuer_hints` (
	`word` text NOT NULL,
	`category_id` integer NOT NULL,
	`hits` integer DEFAULT 1 NOT NULL,
	PRIMARY KEY(`word`, `category_id`)
);
--> statement-breakpoint
CREATE TABLE `merchant_rules` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`key` text NOT NULL,
	`card` text,
	`category_id` integer,
	`ask` integer DEFAULT false NOT NULL,
	`note` text,
	`sample` text,
	`hits` integer DEFAULT 0 NOT NULL,
	`last_seen` text,
	`import_id` integer,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `merchant_rules_key` ON `merchant_rules` (`key`);--> statement-breakpoint
ALTER TABLE `accounts` ADD `last4` text;--> statement-breakpoint
ALTER TABLE `expenses` ADD `source` text DEFAULT 'manual' NOT NULL;--> statement-breakpoint
ALTER TABLE `expenses` ADD `import_id` integer;--> statement-breakpoint
ALTER TABLE `expenses` ADD `orig_amount` integer;--> statement-breakpoint
ALTER TABLE `expenses` ADD `currency` text;--> statement-breakpoint
ALTER TABLE `expenses` ADD `rate` real;--> statement-breakpoint
CREATE INDEX `expenses_import` ON `expenses` (`import_id`);