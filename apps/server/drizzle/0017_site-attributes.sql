ALTER TABLE `profile_sites` ADD `player_type` integer;--> statement-breakpoint
ALTER TABLE `profile_sites` ADD `player_url` text;--> statement-breakpoint
ALTER TABLE `profile_sites` ADD `click_selector` text;--> statement-breakpoint
ALTER TABLE `sites` ADD `ext` text;--> statement-breakpoint
ALTER TABLE `sites` ADD `jar` text;--> statement-breakpoint
ALTER TABLE `sites` ADD `searchable` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `sites` ADD `quick_search` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `sites` ADD `filterable` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `sites` ADD `hide` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `sites` ADD `categories` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `sites` ADD `style` text;