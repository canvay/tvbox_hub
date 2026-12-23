-- 来源与上架状态（#184）：站点、站点接口、频道、频道组、外部直播源补「来源」三列；
-- 存量数据来源留空（不回填成手动添加）。
-- 站点、站点接口、频道、频道组补「上架状态」，存量与新建一律默认下架；外部直播源不设上架状态。
ALTER TABLE `resource_sites` ADD COLUMN `source_type` text;
--> statement-breakpoint
ALTER TABLE `resource_sites` ADD COLUMN `source_ref` text;
--> statement-breakpoint
ALTER TABLE `resource_sites` ADD COLUMN `source_name` text;
--> statement-breakpoint
ALTER TABLE `sites` ADD COLUMN `source_type` text;
--> statement-breakpoint
ALTER TABLE `sites` ADD COLUMN `source_ref` text;
--> statement-breakpoint
ALTER TABLE `sites` ADD COLUMN `source_name` text;
--> statement-breakpoint
ALTER TABLE `live_groups` ADD COLUMN `source_type` text;
--> statement-breakpoint
ALTER TABLE `live_groups` ADD COLUMN `source_ref` text;
--> statement-breakpoint
ALTER TABLE `live_groups` ADD COLUMN `source_name` text;
--> statement-breakpoint
ALTER TABLE `live_channels` ADD COLUMN `source_type` text;
--> statement-breakpoint
ALTER TABLE `live_channels` ADD COLUMN `source_ref` text;
--> statement-breakpoint
ALTER TABLE `live_channels` ADD COLUMN `source_name` text;
--> statement-breakpoint
ALTER TABLE `external_live_sources` ADD COLUMN `source_type` text;
--> statement-breakpoint
ALTER TABLE `external_live_sources` ADD COLUMN `source_ref` text;
--> statement-breakpoint
ALTER TABLE `external_live_sources` ADD COLUMN `source_name` text;
--> statement-breakpoint
ALTER TABLE `resource_sites` ADD COLUMN `listing_status` text NOT NULL DEFAULT 'unlisted';
--> statement-breakpoint
ALTER TABLE `sites` ADD COLUMN `listing_status` text NOT NULL DEFAULT 'unlisted';
--> statement-breakpoint
ALTER TABLE `live_groups` ADD COLUMN `listing_status` text NOT NULL DEFAULT 'unlisted';
--> statement-breakpoint
ALTER TABLE `live_channels` ADD COLUMN `listing_status` text NOT NULL DEFAULT 'unlisted';
--> statement-breakpoint
CREATE INDEX `resource_sites_listing_status_idx` ON `resource_sites` (`listing_status`);
--> statement-breakpoint
CREATE INDEX `sites_listing_status_idx` ON `sites` (`listing_status`);
--> statement-breakpoint
CREATE INDEX `live_groups_listing_status_idx` ON `live_groups` (`listing_status`);
--> statement-breakpoint
CREATE INDEX `live_channels_listing_status_idx` ON `live_channels` (`listing_status`);
