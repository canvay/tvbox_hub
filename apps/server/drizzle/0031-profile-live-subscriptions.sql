-- 方案改为引用直播订阅；form 决定 lives 输出内置分组还是外链订阅地址。
CREATE TABLE `profile_live_subscriptions` (
  `profile_id` integer NOT NULL REFERENCES `profiles`(`id`) ON DELETE cascade,
  `subscription_id` integer NOT NULL REFERENCES `live_subscriptions`(`id`) ON DELETE cascade,
  `form` text DEFAULT 'external' NOT NULL,
  `sort_order` integer DEFAULT 0 NOT NULL,
  PRIMARY KEY (`profile_id`, `subscription_id`)
);
--> statement-breakpoint
-- 旧方案成员频道的自动迁移：为每个有频道成员的方案建一个等价订阅（slug 截断以符合 32 位上限）。
-- 保留原 channelIds 成员，输出侧优先使用订阅成员，待契约收口票再删除旧路径。
INSERT INTO `live_subscriptions` (`name`, `slug`, `created_at`, `updated_at`)
SELECT
  `p`.`name` || '-直播',
  substr(`p`.`slug`, 1, 27) || '-live',
  unixepoch() * 1000,
  unixepoch() * 1000
FROM `profiles` `p`
WHERE EXISTS (
  SELECT 1 FROM `profile_live_channels` `plc` WHERE `plc`.`profile_id` = `p`.`id`
)
AND NOT EXISTS (
  SELECT 1 FROM `live_subscriptions` `ls` WHERE `ls`.`slug` = substr(`p`.`slug`, 1, 27) || '-live'
);
--> statement-breakpoint
INSERT INTO `profile_live_subscriptions` (`profile_id`, `subscription_id`, `form`, `sort_order`)
SELECT `p`.`id`, `ls`.`id`, 'external', 0
FROM `profiles` `p`
JOIN `live_subscriptions` `ls` ON `ls`.`slug` = substr(`p`.`slug`, 1, 27) || '-live'
WHERE EXISTS (
  SELECT 1 FROM `profile_live_channels` `plc` WHERE `plc`.`profile_id` = `p`.`id`
);
