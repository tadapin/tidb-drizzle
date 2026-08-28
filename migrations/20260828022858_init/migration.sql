CREATE TABLE `comments` (
	`id` bigint AUTO_INCREMENT PRIMARY KEY,
	`post_id` bigint NOT NULL,
	`user_id` bigint NOT NULL,
	`body` text NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP(3))
);
--> statement-breakpoint
CREATE TABLE `events` (
	-- [手編集] TiDB の AUTO_RANDOM。連番による書き込みホットスポットを避ける
	`id` bigint AUTO_RANDOM PRIMARY KEY,
	`user_id` bigint NOT NULL,
	`type` varchar(50) NOT NULL,
	`payload` json,
	`created_at` datetime(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP(3))
)
-- [手編集] TiDB の TTL。created_at から 7 日経過した行をバックグラウンドで自動削除する
TTL = `created_at` + INTERVAL 7 DAY TTL_ENABLE = 'ON';
--> statement-breakpoint
CREATE TABLE `posts` (
	`id` bigint AUTO_INCREMENT PRIMARY KEY,
	`user_id` bigint NOT NULL,
	`title` varchar(200) NOT NULL,
	`body` text NOT NULL,
	`published` boolean NOT NULL DEFAULT false,
	`created_at` datetime(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP(3))
);
--> statement-breakpoint
CREATE TABLE `users` (
	`id` bigint AUTO_INCREMENT PRIMARY KEY,
	`name` varchar(100) NOT NULL,
	`email` varchar(255) NOT NULL,
	`attributes` json,
	`plan` varchar(20) GENERATED ALWAYS AS (`attributes`->>'$.plan') VIRTUAL,
	`created_at` datetime(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP(3)),
	CONSTRAINT `users_email_key` UNIQUE INDEX(`email`)
);
--> statement-breakpoint
CREATE INDEX `comments_post_id_idx` ON `comments` (`post_id`);--> statement-breakpoint
CREATE INDEX `comments_user_id_idx` ON `comments` (`user_id`);--> statement-breakpoint
CREATE INDEX `events_user_id_idx` ON `events` (`user_id`);--> statement-breakpoint
CREATE INDEX `posts_user_id_idx` ON `posts` (`user_id`);--> statement-breakpoint
CREATE INDEX `idx_users_plan` ON `users` (`plan`);--> statement-breakpoint
ALTER TABLE `comments` ADD CONSTRAINT `comments_post_id_posts_id_fkey` FOREIGN KEY (`post_id`) REFERENCES `posts`(`id`) ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE `comments` ADD CONSTRAINT `comments_user_id_users_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE `posts` ADD CONSTRAINT `posts_user_id_users_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE;