-- Jar 包地址拆分：新增独立 md5 与原始后缀列，存量 url 只保留干净地址
ALTER TABLE `spider_jars` ADD COLUMN `md5` TEXT;
--> statement-breakpoint
ALTER TABLE `spider_jars` ADD COLUMN `url_suffix` TEXT;
--> statement-breakpoint
-- 存量后缀形如 ;md5;<值>[;hash]：md5 取 ;md5; 后的第一段，后缀整段回拼保证输出逐字节不变
UPDATE `spider_jars`
SET
  `url_suffix` = substr(`url`, instr(`url`, ';')),
  `md5` = CASE
    WHEN instr(lower(`url`), ';md5;') > 0
      THEN substr(
        `url`,
        instr(lower(`url`), ';md5;') + 5,
        instr(substr(`url`, instr(lower(`url`), ';md5;') + 5) || ';', ';') - 1
      )
    ELSE NULL
  END,
  `url` = substr(`url`, 1, instr(`url`, ';') - 1)
WHERE instr(`url`, ';') > 0;
