CREATE TABLE `config_versions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`config_json` text NOT NULL,
	`enabled_site_ids` text NOT NULL,
	`created_at` integer NOT NULL
);
