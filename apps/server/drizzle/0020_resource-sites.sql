CREATE TABLE `resource_sites` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`host` text NOT NULL,
	`name` text NOT NULL,
	`remark` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `resource_sites_host_unique` ON `resource_sites` (`host`);--> statement-breakpoint
CREATE UNIQUE INDEX `resource_sites_name_unique` ON `resource_sites` (`name`);--> statement-breakpoint
ALTER TABLE `sites` ADD `site_id` integer REFERENCES `resource_sites`(`id`) ON DELETE set null;--> statement-breakpoint
-- 存量归组：按接口已有 host（小写归一化）建站并关联；无 host 的接口保持未关联
INSERT INTO `resource_sites` (`host`, `name`, `created_at`, `updated_at`)
SELECT h, h, strftime('%s','now')*1000, strftime('%s','now')*1000
FROM (SELECT DISTINCT lower(trim(host)) AS h FROM `sites` WHERE host IS NOT NULL AND trim(host) <> '')
WHERE NOT EXISTS (SELECT 1 FROM `resource_sites` rs WHERE rs.host = h);--> statement-breakpoint
UPDATE `sites` SET `site_id` = (SELECT rs.id FROM `resource_sites` rs WHERE rs.host = lower(trim(`sites`.`host`)))
WHERE `host` IS NOT NULL AND trim(`host`) <> '';
