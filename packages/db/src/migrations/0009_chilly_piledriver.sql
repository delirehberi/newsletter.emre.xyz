CREATE TABLE `dm_broadcasts` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`newsletter_id` text,
	`protocol` text NOT NULL,
	`total_count` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`newsletter_id`) REFERENCES `newsletters`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `dm_broadcasts_user_created_idx` ON `dm_broadcasts` (`user_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `dm_deliveries` (
	`id` text PRIMARY KEY NOT NULL,
	`broadcast_id` text NOT NULL,
	`user_id` text NOT NULL,
	`contact_id` text,
	`recipient_pubkey` text NOT NULL,
	`relays` text NOT NULL,
	`event` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`relays_pending` integer NOT NULL,
	`error` text,
	`sent_at` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`broadcast_id`) REFERENCES `dm_broadcasts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`contact_id`) REFERENCES `contacts`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `dm_deliveries_broadcast_status_idx` ON `dm_deliveries` (`broadcast_id`,`status`);--> statement-breakpoint
CREATE INDEX `dm_deliveries_user_idx` ON `dm_deliveries` (`user_id`);--> statement-breakpoint
ALTER TABLE `contacts` ADD `nostr_pubkey` text;--> statement-breakpoint
ALTER TABLE `contacts` ADD `dm_opt_in_at` integer;--> statement-breakpoint
CREATE INDEX `contacts_user_dm_opt_in_idx` ON `contacts` (`user_id`,`dm_opt_in_at`);