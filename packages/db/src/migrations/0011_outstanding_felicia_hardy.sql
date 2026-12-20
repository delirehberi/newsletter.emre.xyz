CREATE TABLE `relay_events` (
	`id` text(64) PRIMARY KEY NOT NULL,
	`pubkey` text(64) NOT NULL,
	`kind` integer NOT NULL,
	`created_at` integer NOT NULL,
	`replace_key` text,
	`zap_recipient` text(64),
	`event_json` text NOT NULL,
	`cached_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `relay_events_pubkey_kind_created_idx` ON `relay_events` (`pubkey`,`kind`,`created_at`);--> statement-breakpoint
CREATE INDEX `relay_events_zap_recipient_idx` ON `relay_events` (`zap_recipient`,`created_at`);--> statement-breakpoint
CREATE INDEX `relay_events_replace_key_idx` ON `relay_events` (`replace_key`);--> statement-breakpoint
CREATE TABLE `relay_sync_states` (
	`pubkey` text(64) NOT NULL,
	`scope` text NOT NULL,
	`synced_at` integer NOT NULL,
	`covered_since` integer NOT NULL,
	PRIMARY KEY(`pubkey`, `scope`)
);
