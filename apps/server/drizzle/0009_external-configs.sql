CREATE TABLE `external_configs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`url` text NOT NULL,
	`remark` text,
	`last_check_status` text DEFAULT 'unknown' NOT NULL,
	`last_check_site_count` integer,
	`last_check_reason` text,
	`last_checked_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
