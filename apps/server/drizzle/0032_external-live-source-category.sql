-- 外部直播源：新增按最近快照自动识别的格式分类（txt / m3u）
ALTER TABLE `external_live_sources` ADD COLUMN `category` text;
