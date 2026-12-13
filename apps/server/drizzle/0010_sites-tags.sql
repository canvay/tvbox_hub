-- 站点「分组」改为「标签」：一个站点可带多个文本标签（JSON 数组字符串，空数组表示无标签）
ALTER TABLE `sites` ADD `tags` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
-- 原分组归属随分组表一并移除，原有分组信息不再保留
ALTER TABLE `sites` DROP COLUMN `group_id`;--> statement-breakpoint
DROP TABLE `site_groups`;
