ALTER TABLE `resource_sites` ADD `default_interface_id` integer REFERENCES `sites`(`id`) ON DELETE set null;--> statement-breakpoint
ALTER TABLE `resource_sites` ADD `health_status` text DEFAULT 'unknown' NOT NULL;--> statement-breakpoint
-- 默认接口取该站点创建最早的接口
UPDATE `resource_sites` SET `default_interface_id` = (SELECT min(`sites`.`id`) FROM `sites` WHERE `sites`.`site_id` = `resource_sites`.`id`);--> statement-breakpoint
-- 检测记录改挂真实站点：按接口所属站点归组；未关联接口的旧记录丢弃
CREATE TABLE `health_checks_new` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`site_id` integer NOT NULL REFERENCES `resource_sites`(`id`) ON DELETE cascade,
	`ok` integer NOT NULL,
	`latency_ms` integer,
	`reason` text,
	`checked_at` integer NOT NULL
);--> statement-breakpoint
INSERT INTO `health_checks_new` (`id`, `site_id`, `ok`, `latency_ms`, `reason`, `checked_at`)
SELECT h.`id`, s.`site_id`, h.`ok`, h.`latency_ms`, h.`reason`, h.`checked_at`
FROM `health_checks` h JOIN `sites` s ON s.`id` = h.`site_id`
WHERE s.`site_id` IS NOT NULL;--> statement-breakpoint
DROP TABLE `health_checks`;--> statement-breakpoint
ALTER TABLE `health_checks_new` RENAME TO `health_checks`;
