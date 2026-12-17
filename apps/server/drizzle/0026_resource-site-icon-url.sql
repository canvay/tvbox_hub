-- 影视站点图标：检测时从上游页面抓取的 favicon 地址
ALTER TABLE `resource_sites` ADD COLUMN `icon_url` TEXT;
