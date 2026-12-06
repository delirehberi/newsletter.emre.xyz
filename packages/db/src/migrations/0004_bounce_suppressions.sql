CREATE TABLE `suppressions` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`email` text NOT NULL,
	`reason` text NOT NULL,
	`detail` text,
	`campaign_id` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `suppressions_user_email_unique_idx` ON `suppressions` (`user_id`,`email`);
--> statement-breakpoint
-- Backfill: contacts already marked bounced stay suppressed even if they are later deleted.
INSERT OR IGNORE INTO `suppressions` (`id`, `user_id`, `email`, `reason`, `detail`, `campaign_id`, `created_at`)
SELECT 'sup_' || `id`, `user_id`, lower(`email`), 'bounce', 'Backfilled from bounced contact', NULL, `updated_at`
FROM `contacts` WHERE `status` = 'bounced';
