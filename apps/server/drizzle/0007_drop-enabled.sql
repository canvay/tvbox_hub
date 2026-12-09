-- 种子：默认方案（slug 固定 default，输出地址不变）
INSERT INTO `profiles` (`name`, `slug`, `created_at`) VALUES ('默认方案', 'default', unixepoch() * 1000);--> statement-breakpoint
-- 种子：flags 池预置事实标准 + 默认方案全选
INSERT INTO `flag_items` (`value`) VALUES ('youku'), ('qq'), ('iqiyi'), ('m3u8');--> statement-breakpoint
INSERT INTO `profile_flags` (`profile_id`, `flag_item_id`)
SELECT (SELECT `id` FROM `profiles` WHERE `slug` = 'default'), `id` FROM `flag_items`;--> statement-breakpoint
-- 种子：现有启用条目迁入默认方案成员关系（直播频道需所在分组同样处于启用状态）
INSERT INTO `profile_sites` (`profile_id`, `site_id`)
SELECT (SELECT `id` FROM `profiles` WHERE `slug` = 'default'), `id` FROM `sites` WHERE `enabled` = 1;--> statement-breakpoint
INSERT INTO `profile_live_channels` (`profile_id`, `channel_id`)
SELECT (SELECT `id` FROM `profiles` WHERE `slug` = 'default'), lc.`id`
FROM `live_channels` lc JOIN `live_groups` lg ON lc.`group_id` = lg.`id`
WHERE lc.`enabled` = 1 AND lg.`enabled` = 1;--> statement-breakpoint
INSERT INTO `profile_parses` (`profile_id`, `parse_id`)
SELECT (SELECT `id` FROM `profiles` WHERE `slug` = 'default'), `id` FROM `parses` WHERE `enabled` = 1;--> statement-breakpoint
ALTER TABLE `live_channels` DROP COLUMN `enabled`;--> statement-breakpoint
ALTER TABLE `live_groups` DROP COLUMN `enabled`;--> statement-breakpoint
ALTER TABLE `parses` DROP COLUMN `enabled`;--> statement-breakpoint
ALTER TABLE `sites` DROP COLUMN `enabled`;
