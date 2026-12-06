ALTER TABLE `campaign_recipients` ADD `queued_at` integer;--> statement-breakpoint
CREATE INDEX `campaign_recipients_status_queued_idx` ON `campaign_recipients` (`status`,`queued_at`);