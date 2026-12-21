-- 爬虫包健康状态：显式检测后落库，供列表状态列与筛选使用（不保留历史）。
ALTER TABLE `spider_jars` ADD COLUMN `health_status` text NOT NULL DEFAULT 'unknown';
--> statement-breakpoint
ALTER TABLE `spider_jars` ADD COLUMN `last_check_latency_ms` integer;
--> statement-breakpoint
ALTER TABLE `spider_jars` ADD COLUMN `last_check_reason` text;
--> statement-breakpoint
ALTER TABLE `spider_jars` ADD COLUMN `last_checked_at` integer;
