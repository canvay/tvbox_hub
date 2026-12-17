-- 站点名称改为展示用，允许重复：移除 name 唯一索引，仅保留 host 唯一
DROP INDEX IF EXISTS `resource_sites_name_unique`;
