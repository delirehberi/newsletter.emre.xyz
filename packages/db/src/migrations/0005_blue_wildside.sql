ALTER TABLE `campaigns` ADD `delivery_mode` text DEFAULT 'platform' NOT NULL;
--> statement-breakpoint
-- Backfill: campaigns that still reference a provider key were billed as custom delivery.
UPDATE `campaigns` SET `delivery_mode` = 'custom' WHERE `provider_key_id` IS NOT NULL;
