-- 默认直播订阅：固定 slug='default'，/api/config/live.txt 固定输出它。
INSERT INTO `live_subscriptions` (`name`, `slug`, `created_at`, `updated_at`)
SELECT '默认直播方案', 'default', unixepoch() * 1000, unixepoch() * 1000
WHERE NOT EXISTS (SELECT 1 FROM `live_subscriptions` WHERE `slug` = 'default');
--> statement-breakpoint
-- 把默认方案原订阅成员中的频道组复制进默认订阅（去重，沿用原顺序）；升级前后 live.txt 内容不变。
INSERT OR IGNORE INTO `live_subscription_groups` (`subscription_id`, `group_id`, `sort_order`)
SELECT
  (SELECT `id` FROM `live_subscriptions` WHERE `slug` = 'default'),
  `lsg`.`group_id`,
  ROW_NUMBER() OVER (ORDER BY `pls`.`sort_order`, `lsg`.`sort_order`, `lsg`.`group_id`) - 1
FROM `profile_live_subscriptions` `pls`
JOIN `live_subscriptions` `ls` ON `ls`.`id` = `pls`.`subscription_id` AND `ls`.`slug` <> 'default'
JOIN `live_subscription_groups` `lsg` ON `lsg`.`subscription_id` = `ls`.`id`
WHERE `pls`.`profile_id` = (SELECT `id` FROM `profiles` WHERE `slug` = 'default' LIMIT 1);
--> statement-breakpoint
-- 默认方案的订阅成员改为仅引用默认订阅；旧自动订阅保留为普通订阅，可继续被其他方案引用。
DELETE FROM `profile_live_subscriptions`
WHERE `profile_id` = (SELECT `id` FROM `profiles` WHERE `slug` = 'default' LIMIT 1);
--> statement-breakpoint
INSERT INTO `profile_live_subscriptions` (`profile_id`, `subscription_id`, `form`, `sort_order`)
SELECT `p`.`id`, (SELECT `id` FROM `live_subscriptions` WHERE `slug` = 'default'), 'external', 0
FROM `profiles` `p` WHERE `p`.`slug` = 'default';
