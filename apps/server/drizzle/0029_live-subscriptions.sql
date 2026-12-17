-- 直播订阅：若干频道组的有序集合，对外提供 TXT 订阅地址。
CREATE TABLE `live_subscriptions` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `name` text NOT NULL,
  `slug` text NOT NULL,
  `epg` text,
  `player_type` integer,
  `created_at` integer NOT NULL,
  `updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `live_subscriptions_slug_unique` ON `live_subscriptions` (`slug`);
--> statement-breakpoint
CREATE TABLE `live_subscription_groups` (
  `subscription_id` integer NOT NULL REFERENCES `live_subscriptions`(`id`) ON DELETE cascade,
  `group_id` integer NOT NULL REFERENCES `live_groups`(`id`) ON DELETE cascade,
  `sort_order` integer DEFAULT 0 NOT NULL,
  PRIMARY KEY (`subscription_id`, `group_id`)
);
