-- type=3 爬虫源新增「爬虫类型」列：按 api 形态区分 js / python / java / http / unknown
ALTER TABLE `sites` ADD `spider_type` text;--> statement-breakpoint
-- 回填历史数据：规则与客户端一致（http…/spider/ → .py → .js → csp_ → 未知）
-- 注意 LIKE 中 _ 是通配符，csp_ 需转义
UPDATE `sites` SET `spider_type` = CASE
  WHEN lower(`url`) LIKE 'http%/spider/%' THEN 'http'
  WHEN lower(`url`) LIKE '%.py%' THEN 'python'
  WHEN lower(`url`) LIKE '%.js%' THEN 'js'
  WHEN lower(`url`) LIKE 'csp\_%' ESCAPE '\' THEN 'java'
  ELSE 'unknown'
END WHERE `type` = 3;
