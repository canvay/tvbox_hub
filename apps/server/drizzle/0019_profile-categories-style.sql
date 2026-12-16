ALTER TABLE `profile_sites` ADD `categories` text;--> statement-breakpoint
ALTER TABLE `profile_sites` ADD `style` text;--> statement-breakpoint
ALTER TABLE `sites` DROP COLUMN `categories`;--> statement-breakpoint
ALTER TABLE `sites` DROP COLUMN `style`;