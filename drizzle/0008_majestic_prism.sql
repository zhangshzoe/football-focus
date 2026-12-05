CREATE TABLE `actual_purchases` (
	`user_id` text NOT NULL,
	`id` text NOT NULL,
	`purchased_at` text NOT NULL,
	`payload_json` text NOT NULL,
	`created_at` text NOT NULL,
	`deleted_at` text,
	PRIMARY KEY(`user_id`, `id`)
);
--> statement-breakpoint
CREATE INDEX `idx_actual_purchases_user_date` ON `actual_purchases` (`user_id`,`purchased_at`,`id`);