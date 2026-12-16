ALTER TABLE `profile_sites` ADD `searchable` integer;--> statement-breakpoint
ALTER TABLE `profile_sites` ADD `quick_search` integer;--> statement-breakpoint
ALTER TABLE `profile_sites` ADD `filterable` integer;--> statement-breakpoint
ALTER TABLE `profile_sites` ADD `hide` integer;--> statement-breakpoint
ALTER TABLE `sites` DROP COLUMN `searchable`;--> statement-breakpoint
ALTER TABLE `sites` DROP COLUMN `quick_search`;--> statement-breakpoint
ALTER TABLE `sites` DROP COLUMN `filterable`;--> statement-breakpoint
ALTER TABLE `sites` DROP COLUMN `hide`;