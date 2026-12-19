CREATE TABLE `subscription_payments` (
	`receipt_id` text PRIMARY KEY NOT NULL,
	`payment_hash` text NOT NULL,
	`tier_id` text NOT NULL,
	`contact_id` text,
	`payer_pubkey` text NOT NULL,
	`amount_sats` integer NOT NULL,
	`paid_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	FOREIGN KEY (`tier_id`) REFERENCES `subscription_tiers`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`contact_id`) REFERENCES `contacts`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `subscription_payments_hash_idx` ON `subscription_payments` (`payment_hash`);--> statement-breakpoint
CREATE INDEX `subscription_payments_contact_expiry_idx` ON `subscription_payments` (`contact_id`,`expires_at`);--> statement-breakpoint
CREATE INDEX `subscription_payments_tier_idx` ON `subscription_payments` (`tier_id`);--> statement-breakpoint
CREATE TABLE `subscription_tiers` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`price_sats` integer NOT NULL,
	`duration_days` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `subscription_tiers_user_name_idx` ON `subscription_tiers` (`user_id`,`name`);--> statement-breakpoint
ALTER TABLE `campaigns` ADD `paid_tier_ids` text;