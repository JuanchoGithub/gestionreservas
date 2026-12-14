CREATE TABLE `conflicts` (
	`id` text PRIMARY KEY NOT NULL,
	`property_id` text NOT NULL,
	`airbnb_event_id` text NOT NULL,
	`booking_event_id` text NOT NULL,
	`detected_at` integer NOT NULL,
	`resolved_at` integer,
	`notified_at` integer,
	FOREIGN KEY (`property_id`) REFERENCES `properties`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`airbnb_event_id`) REFERENCES `events`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`booking_event_id`) REFERENCES `events`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `conflicts_pair_unique` ON `conflicts` (`airbnb_event_id`,`booking_event_id`);--> statement-breakpoint
CREATE INDEX `conflicts_property_open_idx` ON `conflicts` (`property_id`,`resolved_at`);--> statement-breakpoint
CREATE TABLE `events` (
	`id` text PRIMARY KEY NOT NULL,
	`property_id` text NOT NULL,
	`source` text NOT NULL,
	`external_uid` text,
	`start_date` text NOT NULL,
	`end_date` text NOT NULL,
	`summary` text,
	`description` text,
	`status` text DEFAULT 'confirmed' NOT NULL,
	`is_echo` integer DEFAULT false NOT NULL,
	`echo_reason` text,
	`missed_syncs` integer DEFAULT 0 NOT NULL,
	`first_seen_at` integer NOT NULL,
	`last_seen_at` integer,
	`cancelled_at` integer,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`property_id`) REFERENCES `properties`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `events_source_uid_unique` ON `events` (`property_id`,`source`,`external_uid`);--> statement-breakpoint
CREATE INDEX `events_property_dates_idx` ON `events` (`property_id`,`start_date`,`end_date`);--> statement-breakpoint
CREATE INDEX `events_property_status_idx` ON `events` (`property_id`,`status`);--> statement-breakpoint
CREATE TABLE `properties` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`timezone` text DEFAULT 'Europe/Madrid' NOT NULL,
	`airbnb_import_url` text,
	`booking_import_url` text,
	`feed_token` text NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `properties_feed_token_unique` ON `properties` (`feed_token`);--> statement-breakpoint
CREATE TABLE `sync_logs` (
	`id` text PRIMARY KEY NOT NULL,
	`property_id` text NOT NULL,
	`source` text NOT NULL,
	`status` text NOT NULL,
	`started_at` integer NOT NULL,
	`finished_at` integer NOT NULL,
	`duration_ms` integer DEFAULT 0 NOT NULL,
	`events_found` integer DEFAULT 0 NOT NULL,
	`new_events` integer DEFAULT 0 NOT NULL,
	`error_message` text,
	FOREIGN KEY (`property_id`) REFERENCES `properties`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `sync_logs_property_started_idx` ON `sync_logs` (`property_id`,`started_at`);--> statement-breakpoint
CREATE TABLE `sync_runs` (
	`id` text PRIMARY KEY NOT NULL,
	`status` text DEFAULT 'running' NOT NULL,
	`started_at` integer NOT NULL,
	`finished_at` integer,
	`summary` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sync_runs_single_running` ON `sync_runs` (`status`) WHERE status = 'running';