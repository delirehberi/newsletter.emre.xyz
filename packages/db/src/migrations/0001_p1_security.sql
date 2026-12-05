CREATE TABLE `nip98_replays` (
	`event_id` text(64) PRIMARY KEY NOT NULL,
	`expires_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `nip98_replays_expires_at_idx` ON `nip98_replays` (`expires_at`);--> statement-breakpoint
CREATE TABLE `rate_limits` (
	`key` text PRIMARY KEY NOT NULL,
	`window_start` integer NOT NULL,
	`count` integer NOT NULL,
	`expires_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `rate_limits_expires_at_idx` ON `rate_limits` (`expires_at`);--> statement-breakpoint
CREATE TABLE `starter_credit_grants` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`nip05` text NOT NULL,
	`credits` integer NOT NULL,
	`granted_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `starter_credit_grants_user_id_unique_idx` ON `starter_credit_grants` (`user_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `starter_credit_grants_nip05_unique_idx` ON `starter_credit_grants` (`nip05`);