CREATE TABLE `nostr_profiles` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`pubkey` text(64) NOT NULL,
	`name` text,
	`display_name` text,
	`about` text,
	`picture` text,
	`banner` text,
	`nip05` text,
	`lud16` text,
	`relays` text,
	`synced_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `nostr_profiles_user_id_idx` ON `nostr_profiles` (`user_id`);--> statement-breakpoint
CREATE INDEX `nostr_profiles_pubkey_idx` ON `nostr_profiles` (`pubkey`);--> statement-breakpoint
CREATE TABLE `nwc_configs` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`wallet_pubkey` text NOT NULL,
	`relay_url` text NOT NULL,
	`encrypted_secret` text NOT NULL,
	`iv` text NOT NULL,
	`auth_tag` text NOT NULL,
	`balance_sats` integer DEFAULT 0 NOT NULL,
	`max_budget_sats` integer DEFAULT 0 NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `nwc_configs_user_id_unique_idx` ON `nwc_configs` (`user_id`);--> statement-breakpoint
CREATE TABLE `provider_keys` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`provider` text NOT NULL,
	`from_email` text,
	`from_name` text,
	`reply_to` text,
	`encrypted_config` text NOT NULL,
	`iv` text NOT NULL,
	`auth_tag` text NOT NULL,
	`is_default` integer DEFAULT false NOT NULL,
	`verified` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `provider_keys_user_id_idx` ON `provider_keys` (`user_id`);--> statement-breakpoint
CREATE INDEX `provider_keys_user_provider_idx` ON `provider_keys` (`user_id`,`provider`);--> statement-breakpoint
CREATE TABLE `users` (
	`id` text PRIMARY KEY NOT NULL,
	`pubkey` text(64) NOT NULL,
	`npub` text NOT NULL,
	`role` text DEFAULT 'creator' NOT NULL,
	`allowed_origins` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_pubkey_unique_idx` ON `users` (`pubkey`);--> statement-breakpoint
CREATE INDEX `users_npub_idx` ON `users` (`npub`);--> statement-breakpoint
CREATE TABLE `contact_tags` (
	`contact_id` text NOT NULL,
	`tag_id` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`contact_id`, `tag_id`),
	FOREIGN KEY (`contact_id`) REFERENCES `contacts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`tag_id`) REFERENCES `tags`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `contact_tags_tag_id_idx` ON `contact_tags` (`tag_id`);--> statement-breakpoint
CREATE TABLE `contacts` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`email` text NOT NULL,
	`name` text,
	`timezone` text DEFAULT 'UTC' NOT NULL,
	`status` text DEFAULT 'subscribed' NOT NULL,
	`metadata` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `contacts_user_email_unique_idx` ON `contacts` (`user_id`,`email`);--> statement-breakpoint
CREATE INDEX `contacts_user_status_idx` ON `contacts` (`user_id`,`status`);--> statement-breakpoint
CREATE INDEX `contacts_user_timezone_idx` ON `contacts` (`user_id`,`timezone`);--> statement-breakpoint
CREATE TABLE `subscription_confirmations` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`contact_id` text NOT NULL,
	`token` text NOT NULL,
	`source` text DEFAULT 'web_form' NOT NULL,
	`expires_at` integer NOT NULL,
	`confirmed_at` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`contact_id`) REFERENCES `contacts`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sub_confirmations_token_unique_idx` ON `subscription_confirmations` (`token`);--> statement-breakpoint
CREATE INDEX `sub_confirmations_contact_idx` ON `subscription_confirmations` (`contact_id`);--> statement-breakpoint
CREATE INDEX `sub_confirmations_user_idx` ON `subscription_confirmations` (`user_id`);--> statement-breakpoint
CREATE TABLE `tags` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`color` text DEFAULT '#6366f1' NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `tags_user_name_unique_idx` ON `tags` (`user_id`,`name`);--> statement-breakpoint
CREATE TABLE `unsubscribes` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`contact_id` text,
	`email` text NOT NULL,
	`reason` text,
	`campaign_id` text,
	`unsubscribed_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`contact_id`) REFERENCES `contacts`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `unsubscribes_user_email_idx` ON `unsubscribes` (`user_id`,`email`);--> statement-breakpoint
CREATE INDEX `unsubscribes_user_id_idx` ON `unsubscribes` (`user_id`);--> statement-breakpoint
CREATE TABLE `campaign_batches` (
	`id` text PRIMARY KEY NOT NULL,
	`campaign_id` text NOT NULL,
	`timezone` text NOT NULL,
	`target_dispatch_time_utc` integer NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`recipients_count` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`dispatched_at` integer,
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `campaign_batches_campaign_id_idx` ON `campaign_batches` (`campaign_id`);--> statement-breakpoint
CREATE INDEX `campaign_batches_status_dispatch_idx` ON `campaign_batches` (`status`,`target_dispatch_time_utc`);--> statement-breakpoint
CREATE TABLE `campaign_recipients` (
	`id` text PRIMARY KEY NOT NULL,
	`campaign_id` text NOT NULL,
	`batch_id` text,
	`contact_id` text NOT NULL,
	`email` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`error_message` text,
	`provider_message_id` text,
	`sent_at` integer,
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`batch_id`) REFERENCES `campaign_batches`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`contact_id`) REFERENCES `contacts`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `campaign_recipients_campaign_id_idx` ON `campaign_recipients` (`campaign_id`);--> statement-breakpoint
CREATE INDEX `campaign_recipients_batch_id_idx` ON `campaign_recipients` (`batch_id`);--> statement-breakpoint
CREATE INDEX `campaign_recipients_status_idx` ON `campaign_recipients` (`status`);--> statement-breakpoint
CREATE TABLE `campaigns` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`newsletter_id` text NOT NULL,
	`template_id` text NOT NULL,
	`provider_key_id` text,
	`name` text NOT NULL,
	`subject` text NOT NULL,
	`from_email` text NOT NULL,
	`from_name` text NOT NULL,
	`reply_to` text,
	`target_send_window_hour` integer DEFAULT 8 NOT NULL,
	`scheduled_date` text NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`total_recipients` integer DEFAULT 0 NOT NULL,
	`sent_count` integer DEFAULT 0 NOT NULL,
	`failed_count` integer DEFAULT 0 NOT NULL,
	`bounced_count` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`newsletter_id`) REFERENCES `newsletters`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`template_id`) REFERENCES `templates`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`provider_key_id`) REFERENCES `provider_keys`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `campaigns_user_id_idx` ON `campaigns` (`user_id`);--> statement-breakpoint
CREATE INDEX `campaigns_user_status_idx` ON `campaigns` (`user_id`,`status`);--> statement-breakpoint
CREATE INDEX `campaigns_newsletter_id_idx` ON `campaigns` (`newsletter_id`);--> statement-breakpoint
CREATE TABLE `newsletters` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`title` text NOT NULL,
	`subtitle` text,
	`edition_number` integer DEFAULT 1 NOT NULL,
	`target_language` text DEFAULT 'en' NOT NULL,
	`model_tier` text DEFAULT 'gemini-3.8-flash' NOT NULL,
	`source_pubkeys` text NOT NULL,
	`source_date_range_start` integer NOT NULL,
	`source_date_range_end` integer NOT NULL,
	`extracted_items_count` integer DEFAULT 0 NOT NULL,
	`structured_content` text NOT NULL,
	`html_content` text NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `newsletters_user_id_idx` ON `newsletters` (`user_id`);--> statement-breakpoint
CREATE INDEX `newsletters_user_status_idx` ON `newsletters` (`user_id`,`status`);--> statement-breakpoint
CREATE TABLE `templates` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text,
	`slug` text NOT NULL,
	`name` text NOT NULL,
	`description` text,
	`is_system` integer DEFAULT false NOT NULL,
	`html_layout` text NOT NULL,
	`css_styles` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `templates_user_id_idx` ON `templates` (`user_id`);--> statement-breakpoint
CREATE INDEX `templates_slug_idx` ON `templates` (`slug`);--> statement-breakpoint
CREATE TABLE `credit_ledger` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`balance_credits` integer DEFAULT 0 NOT NULL,
	`total_purchased` integer DEFAULT 0 NOT NULL,
	`total_consumed` integer DEFAULT 0 NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `credit_ledger_user_id_unique_idx` ON `credit_ledger` (`user_id`);--> statement-breakpoint
CREATE TABLE `credit_transactions` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`type` text NOT NULL,
	`amount` integer NOT NULL,
	`balance_after` integer NOT NULL,
	`reference_id` text,
	`description` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `credit_transactions_user_id_idx` ON `credit_transactions` (`user_id`);--> statement-breakpoint
CREATE INDEX `credit_transactions_user_type_idx` ON `credit_transactions` (`user_id`,`type`);--> statement-breakpoint
CREATE TABLE `lightning_invoices` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`payment_request` text NOT NULL,
	`payment_hash` text(64) NOT NULL,
	`amount_sats` integer NOT NULL,
	`credits_awarded` integer NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`expires_at` integer NOT NULL,
	`paid_at` integer,
	`nwc_preimage` text,
	`verify_url` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `lightning_invoices_payment_hash_unique_idx` ON `lightning_invoices` (`payment_hash`);--> statement-breakpoint
CREATE INDEX `lightning_invoices_user_id_idx` ON `lightning_invoices` (`user_id`);--> statement-breakpoint
CREATE INDEX `lightning_invoices_status_idx` ON `lightning_invoices` (`status`);--> statement-breakpoint
CREATE TABLE `webhook_deliveries` (
	`id` text PRIMARY KEY NOT NULL,
	`webhook_id` text NOT NULL,
	`user_id` text NOT NULL,
	`event` text NOT NULL,
	`delivery_id` text NOT NULL,
	`payload` text NOT NULL,
	`status_code` integer,
	`response_body` text,
	`duration_ms` integer,
	`attempt` integer DEFAULT 1 NOT NULL,
	`max_attempts` integer DEFAULT 4 NOT NULL,
	`next_retry_at` integer,
	`status` text DEFAULT 'pending' NOT NULL,
	`created_at` integer NOT NULL,
	`completed_at` integer,
	FOREIGN KEY (`webhook_id`) REFERENCES `webhooks`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `webhook_deliveries_delivery_id_unique_idx` ON `webhook_deliveries` (`delivery_id`);--> statement-breakpoint
CREATE INDEX `webhook_deliveries_webhook_id_idx` ON `webhook_deliveries` (`webhook_id`);--> statement-breakpoint
CREATE INDEX `webhook_deliveries_user_id_idx` ON `webhook_deliveries` (`user_id`);--> statement-breakpoint
CREATE INDEX `webhook_deliveries_status_retry_idx` ON `webhook_deliveries` (`status`,`next_retry_at`);--> statement-breakpoint
CREATE TABLE `webhooks` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`url` text NOT NULL,
	`secret` text NOT NULL,
	`description` text,
	`events` text NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	`failure_count` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `webhooks_user_id_idx` ON `webhooks` (`user_id`);--> statement-breakpoint
CREATE INDEX `webhooks_user_active_idx` ON `webhooks` (`user_id`,`is_active`);