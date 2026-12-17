-- 方案直播成员已统一到 profile_live_members，删除两张旧成员表。
DROP TABLE IF EXISTS `profile_live_channels`;
--> statement-breakpoint
DROP TABLE IF EXISTS `profile_live_subscriptions`;
