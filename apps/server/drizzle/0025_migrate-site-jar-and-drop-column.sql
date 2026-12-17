-- 存量 jar 字符串转为 Jar 包绑定，随后下线接口级 jar 列。
-- 1) 为存量非空 sites.jar 建/复用 Jar 包（按干净 url 去重，拆出 md5 与后缀）
INSERT INTO `spider_jars` (`name`, `url`, `md5`, `url_suffix`)
SELECT
  substr(`s`.`jar`, 1, instr(`s`.`jar` || ';', ';') - 1),
  substr(`s`.`jar`, 1, instr(`s`.`jar` || ';', ';') - 1),
  CASE WHEN instr(lower(`s`.`jar`), ';md5;') > 0
    THEN substr(
      `s`.`jar`,
      instr(lower(`s`.`jar`), ';md5;') + 5,
      instr(substr(`s`.`jar`, instr(lower(`s`.`jar`), ';md5;') + 5) || ';', ';') - 1
    )
    ELSE NULL END,
  substr(`s`.`jar`, instr(`s`.`jar`, ';'))
FROM `sites` `s`
WHERE `s`.`jar` IS NOT NULL AND `s`.`jar` <> ''
  AND NOT EXISTS (
    SELECT 1 FROM `spider_jars` `j`
    WHERE `j`.`url` = substr(`s`.`jar`, 1, instr(`s`.`jar` || ';', ';') - 1)
  );
--> statement-breakpoint
-- 2) 回填 jar_id（干净 url 精确匹配）
UPDATE `sites`
SET `jar_id` = (
  SELECT `j`.`id` FROM `spider_jars` `j`
  WHERE `j`.`url` = substr(`sites`.`jar`, 1, instr(`sites`.`jar` || ';', ';') - 1)
  LIMIT 1
)
WHERE `jar` IS NOT NULL AND `jar` <> '' AND `jar_id` IS NULL;
--> statement-breakpoint
-- 3) 空 jar 的 Java 接口：按引用它的方案中创建最早且有 spider 的那个绑定
UPDATE `sites`
SET `jar_id` = (
  SELECT `p`.`spider_id`
  FROM `profile_sites` `ps`
  JOIN `profiles` `p` ON `p`.`id` = `ps`.`profile_id`
  WHERE `ps`.`site_id` = `sites`.`id` AND `p`.`spider_id` IS NOT NULL
  ORDER BY `p`.`id` ASC
  LIMIT 1
)
WHERE `spider_type` = 'java' AND (`jar` IS NULL OR `jar` = '') AND `jar_id` IS NULL;
--> statement-breakpoint
-- 4) 接口级 jar 字符串列下线；地址统一由绑定的 Jar 包提供
ALTER TABLE `sites` DROP COLUMN `jar`;
