CREATE TABLE `flag_items` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`value` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `flag_items_value_unique` ON `flag_items` (`value`);--> statement-breakpoint
CREATE TABLE `profile_flags` (
	`profile_id` integer NOT NULL,
	`flag_item_id` integer NOT NULL,
	PRIMARY KEY(`profile_id`, `flag_item_id`),
	FOREIGN KEY (`profile_id`) REFERENCES `profiles`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`flag_item_id`) REFERENCES `flag_items`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `profile_live_channels` (
	`profile_id` integer NOT NULL,
	`channel_id` integer NOT NULL,
	PRIMARY KEY(`profile_id`, `channel_id`),
	FOREIGN KEY (`profile_id`) REFERENCES `profiles`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`channel_id`) REFERENCES `live_channels`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `profile_parses` (
	`profile_id` integer NOT NULL,
	`parse_id` integer NOT NULL,
	PRIMARY KEY(`profile_id`, `parse_id`),
	FOREIGN KEY (`profile_id`) REFERENCES `profiles`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`parse_id`) REFERENCES `parses`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `profile_sites` (
	`profile_id` integer NOT NULL,
	`site_id` integer NOT NULL,
	PRIMARY KEY(`profile_id`, `site_id`),
	FOREIGN KEY (`profile_id`) REFERENCES `profiles`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`site_id`) REFERENCES `sites`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `profiles` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`slug` text NOT NULL,
	`wallpaper_id` integer,
	`spider_id` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`wallpaper_id`) REFERENCES `wallpapers`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`spider_id`) REFERENCES `spider_jars`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `profiles_slug_unique` ON `profiles` (`slug`);--> statement-breakpoint
CREATE TABLE `site_groups` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `spider_jars` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`url` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `wallpapers` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`url` text NOT NULL
);
