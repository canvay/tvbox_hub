-- 外部配置源记录最近一次检测的响应耗时（毫秒；失败路径也记，null 表示从未检测）
ALTER TABLE `external_configs` ADD `last_check_latency_ms` integer;