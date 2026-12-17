-- 直播频道组支持密码；频道播放线路由无名字符串升级为带可选名称的对象。
ALTER TABLE `live_groups` ADD COLUMN `password` TEXT;
--> statement-breakpoint
-- 存量 urls 字符串数组迁移为 {url} 对象数组。
-- 旧值里残留的 `$线路名` 由读取层的 normalizeLiveLines 继续拆分，这里不重复处理。
UPDATE `live_channels`
SET `urls` = (
  SELECT json_group_array(json_object('url', `je`.`value`))
  FROM json_each(`live_channels`.`urls`) `je`
)
WHERE `urls` IS NOT NULL
  AND json_type(`urls`, '$[0]') = 'text';
