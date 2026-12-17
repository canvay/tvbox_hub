-- Java 站点接口绑定 Jar 包：新增外键，删除包时接口自动解绑
ALTER TABLE `sites` ADD COLUMN `jar_id` INTEGER REFERENCES `spider_jars`(`id`) ON DELETE set null;
