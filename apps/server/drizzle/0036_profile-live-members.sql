-- 方案直播成员统一表：kind 区分频道组 / 外部直播源 / 直播订阅；form 仅订阅有意义。
CREATE TABLE `profile_live_members` (
  `profile_id` integer NOT NULL REFERENCES `profiles`(`id`) ON DELETE cascade,
  `kind` text NOT NULL,
  `ref_id` integer NOT NULL,
  `form` text,
  `sort_order` integer DEFAULT 0 NOT NULL,
  PRIMARY KEY (`profile_id`, `kind`, `ref_id`)
);
--> statement-breakpoint
-- 存量「方案 ↔ 直播订阅」成员迁入统一表，保留形式与顺序。
INSERT INTO `profile_live_members` (`profile_id`, `kind`, `ref_id`, `form`, `sort_order`)
SELECT `profile_id`, 'subscription', `subscription_id`, `form`, `sort_order`
FROM `profile_live_subscriptions`;
--> statement-breakpoint
-- SQLite 单列无法声明指向三张表的多态外键，被引实体删除时由触发器按 kind 级联清理成员。
CREATE TRIGGER `profile_live_members_group_cleanup`
AFTER DELETE ON `live_groups` BEGIN
  DELETE FROM `profile_live_members` WHERE `kind` = 'group' AND `ref_id` = OLD.`id`;
END;
--> statement-breakpoint
CREATE TRIGGER `profile_live_members_external_cleanup`
AFTER DELETE ON `external_live_sources` BEGIN
  DELETE FROM `profile_live_members` WHERE `kind` = 'external' AND `ref_id` = OLD.`id`;
END;
--> statement-breakpoint
CREATE TRIGGER `profile_live_members_subscription_cleanup`
AFTER DELETE ON `live_subscriptions` BEGIN
  DELETE FROM `profile_live_members` WHERE `kind` = 'subscription' AND `ref_id` = OLD.`id`;
END;
