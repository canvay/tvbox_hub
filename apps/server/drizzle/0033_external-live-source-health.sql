-- 外部直播源健康状态：显式检测后落库，供列表健康列与筛选使用（不保留历史）。
ALTER TABLE `external_live_sources` ADD COLUMN `health_status` text NOT NULL DEFAULT 'unknown';
--> statement-breakpoint
ALTER TABLE `external_live_sources` ADD COLUMN `last_check_latency_ms` integer;
--> statement-breakpoint
ALTER TABLE `external_live_sources` ADD COLUMN `last_check_reason` text;
--> statement-breakpoint
ALTER TABLE `external_live_sources` ADD COLUMN `last_checked_at` integer;
