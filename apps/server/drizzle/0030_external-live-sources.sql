-- 外部直播源：外部配置里 lives 的外部订阅条目落成的一等实体，url 唯一。
CREATE TABLE `external_live_sources` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `name` text NOT NULL,
  `type` text,
  `url` text NOT NULL,
  `epg` text,
  `player_type` integer,
  `last_content` text,
  `last_fetch_via` text,
  `last_fetched_at` integer,
  `created_at` integer NOT NULL,
  `updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `external_live_sources_url_unique` ON `external_live_sources` (`url`);
