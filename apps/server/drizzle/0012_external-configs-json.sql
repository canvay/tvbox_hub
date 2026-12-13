-- 外部配置源记录最近一次拉取的配置原文（仅存最新一次，不做历史）
ALTER TABLE `external_configs` ADD `last_config_json` text;--> statement-breakpoint
ALTER TABLE `external_configs` ADD `last_fetch_via` text;--> statement-breakpoint
ALTER TABLE `external_configs` ADD `last_fetched_at` integer;
