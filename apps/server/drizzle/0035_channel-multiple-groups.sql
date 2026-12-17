-- 频道改为可归属多个频道组：新增多对多关联，频道名全局唯一，移除频道上的单组外键。
CREATE TABLE `live_channel_groups` (
  `channel_id` integer NOT NULL REFERENCES `live_channels`(`id`) ON DELETE cascade,
  `group_id` integer NOT NULL REFERENCES `live_groups`(`id`) ON DELETE cascade,
  PRIMARY KEY (`channel_id`, `group_id`)
);
--> statement-breakpoint
-- 存量单组归属转为关联行。
INSERT INTO `live_channel_groups` (`channel_id`, `group_id`)
SELECT `id`, `group_id` FROM `live_channels`;
--> statement-breakpoint
-- 同名频道跨组合并：保留最小 id 为规范频道，先合并线路（按 url 去重）。
UPDATE `live_channels`
SET `urls` = (
  SELECT json_group_array(json(`j`.`value`))
  FROM (
    SELECT json_extract(`je`.`value`, '$.url') AS `k`, MIN(`je`.`value`) AS `value`
    FROM `live_channels` `c`, json_each(`c`.`urls`) `je`
    WHERE `c`.`name` = `live_channels`.`name`
    GROUP BY json_extract(`je`.`value`, '$.url')
  ) `j`
)
WHERE `id` IN (
  SELECT MIN(`id`) FROM `live_channels` GROUP BY `name` HAVING COUNT(*) > 1
);
--> statement-breakpoint
-- 重指向规范频道的归属与方案成员，再删除同名重复频道。
INSERT OR IGNORE INTO `live_channel_groups` (`channel_id`, `group_id`)
SELECT (SELECT MIN(`c2`.`id`) FROM `live_channels` `c2` WHERE `c2`.`name` = `c`.`name`), `lcg`.`group_id`
FROM `live_channel_groups` `lcg`
JOIN `live_channels` `c` ON `c`.`id` = `lcg`.`channel_id`
WHERE `c`.`id` <> (SELECT MIN(`c2`.`id`) FROM `live_channels` `c2` WHERE `c2`.`name` = `c`.`name`);
--> statement-breakpoint
INSERT OR IGNORE INTO `profile_live_channels` (`profile_id`, `channel_id`)
SELECT `plc`.`profile_id`, (SELECT MIN(`c2`.`id`) FROM `live_channels` `c2` WHERE `c2`.`name` = `c`.`name`)
FROM `profile_live_channels` `plc`
JOIN `live_channels` `c` ON `c`.`id` = `plc`.`channel_id`
WHERE `c`.`id` <> (SELECT MIN(`c2`.`id`) FROM `live_channels` `c2` WHERE `c2`.`name` = `c`.`name`);
--> statement-breakpoint
DELETE FROM `live_channel_groups`
WHERE `channel_id` IN (
  SELECT `c`.`id` FROM `live_channels` `c`
  WHERE `c`.`id` <> (SELECT MIN(`c2`.`id`) FROM `live_channels` `c2` WHERE `c2`.`name` = `c`.`name`)
);
--> statement-breakpoint
DELETE FROM `profile_live_channels`
WHERE `channel_id` IN (
  SELECT `c`.`id` FROM `live_channels` `c`
  WHERE `c`.`id` <> (SELECT MIN(`c2`.`id`) FROM `live_channels` `c2` WHERE `c2`.`name` = `c`.`name`)
);
--> statement-breakpoint
DELETE FROM `live_channels`
WHERE `id` IN (
  SELECT `c`.`id` FROM `live_channels` `c`
  WHERE `c`.`id` <> (SELECT MIN(`c2`.`id`) FROM `live_channels` `c2` WHERE `c2`.`name` = `c`.`name`)
);
--> statement-breakpoint
-- 重建表以移除 group_id 列并给 name 加唯一约束（子表外键名保持 live_channels 不变）。
CREATE TABLE `live_channels_new` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `name` text NOT NULL,
  `urls` text NOT NULL,
  `created_at` integer NOT NULL,
  `updated_at` integer NOT NULL
);
--> statement-breakpoint
INSERT INTO `live_channels_new` (`id`, `name`, `urls`, `created_at`, `updated_at`)
SELECT `id`, `name`, `urls`, `created_at`, `updated_at` FROM `live_channels`;
--> statement-breakpoint
DROP TABLE `live_channels`;
--> statement-breakpoint
ALTER TABLE `live_channels_new` RENAME TO `live_channels`;
--> statement-breakpoint
CREATE UNIQUE INDEX `live_channels_name_unique` ON `live_channels` (`name`);
