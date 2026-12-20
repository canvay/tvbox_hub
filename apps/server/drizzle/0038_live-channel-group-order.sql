-- 频道在组内支持自定义展示顺序：为频道↔频道组关联增加 sort_order，并按现有插入顺序回填。
ALTER TABLE `live_channel_groups` ADD `sort_order` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
UPDATE `live_channel_groups`
SET `sort_order` = (
  SELECT COUNT(*)
  FROM `live_channel_groups` AS `prev`
  WHERE `prev`.`group_id` = `live_channel_groups`.`group_id`
    AND `prev`.`rowid` < `live_channel_groups`.`rowid`
);