ALTER TABLE `profile_sites` ADD `sort_order` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
-- 回填为站点 id，复现升级前「按 site id 升序输出」的行为，老数据无感知
UPDATE `profile_sites` SET `sort_order` = `site_id`;