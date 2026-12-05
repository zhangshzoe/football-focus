CREATE TABLE `actual_purchase_result_cache` (
	`user_id` text NOT NULL,
	`result_date` text NOT NULL,
	`payload_json` text NOT NULL,
	`checked_at` text NOT NULL,
	PRIMARY KEY(`user_id`, `result_date`)
);
--> statement-breakpoint
CREATE TABLE `actual_purchase_settlements` (
	`user_id` text NOT NULL,
	`purchase_id` text NOT NULL,
	`payload_json` text NOT NULL,
	`version` text NOT NULL,
	`ack_version` text,
	`checked_at` text NOT NULL,
	PRIMARY KEY(`user_id`, `purchase_id`)
);
