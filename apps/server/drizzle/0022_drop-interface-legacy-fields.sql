-- 接口不再保留官网地址、文本标签与健康状态：健康归真实站点，标签能力整体移除
ALTER TABLE `sites` DROP COLUMN `portal_url`;
--> statement-breakpoint
ALTER TABLE `sites` DROP COLUMN `tags`;
--> statement-breakpoint
ALTER TABLE `sites` DROP COLUMN `health_status`;
