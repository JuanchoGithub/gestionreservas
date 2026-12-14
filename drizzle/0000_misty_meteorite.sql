CREATE TYPE "public"."event_source" AS ENUM('airbnb', 'booking', 'manual');--> statement-breakpoint
CREATE TYPE "public"."event_status" AS ENUM('confirmed', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."sync_run_status" AS ENUM('running', 'success', 'error');--> statement-breakpoint
CREATE TYPE "public"."sync_status" AS ENUM('success', 'error', 'skipped');--> statement-breakpoint
CREATE TABLE "conflicts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"property_id" uuid NOT NULL,
	"airbnb_event_id" uuid NOT NULL,
	"booking_event_id" uuid NOT NULL,
	"detected_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resolved_at" timestamp with time zone,
	"notified_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"property_id" uuid NOT NULL,
	"source" "event_source" NOT NULL,
	"external_uid" text,
	"start_date" date NOT NULL,
	"end_date" date NOT NULL,
	"summary" text,
	"status" "event_status" DEFAULT 'confirmed' NOT NULL,
	"is_echo" boolean DEFAULT false NOT NULL,
	"echo_reason" text,
	"missed_syncs" integer DEFAULT 0 NOT NULL,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "properties" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"timezone" text DEFAULT 'Europe/Madrid' NOT NULL,
	"airbnb_import_url" text,
	"booking_import_url" text,
	"feed_token" text NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "properties_feed_token_unique" UNIQUE("feed_token")
);
--> statement-breakpoint
CREATE TABLE "sync_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"property_id" uuid NOT NULL,
	"source" "event_source" NOT NULL,
	"status" "sync_status" NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"finished_at" timestamp with time zone DEFAULT now() NOT NULL,
	"duration_ms" integer DEFAULT 0 NOT NULL,
	"events_found" integer DEFAULT 0 NOT NULL,
	"new_events" integer DEFAULT 0 NOT NULL,
	"error_message" text
);
--> statement-breakpoint
CREATE TABLE "sync_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"status" "sync_run_status" DEFAULT 'running' NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"summary" jsonb
);
--> statement-breakpoint
ALTER TABLE "conflicts" ADD CONSTRAINT "conflicts_property_id_properties_id_fk" FOREIGN KEY ("property_id") REFERENCES "public"."properties"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conflicts" ADD CONSTRAINT "conflicts_airbnb_event_id_events_id_fk" FOREIGN KEY ("airbnb_event_id") REFERENCES "public"."events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conflicts" ADD CONSTRAINT "conflicts_booking_event_id_events_id_fk" FOREIGN KEY ("booking_event_id") REFERENCES "public"."events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_property_id_properties_id_fk" FOREIGN KEY ("property_id") REFERENCES "public"."properties"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sync_logs" ADD CONSTRAINT "sync_logs_property_id_properties_id_fk" FOREIGN KEY ("property_id") REFERENCES "public"."properties"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "conflicts_pair_unique" ON "conflicts" USING btree ("airbnb_event_id","booking_event_id");--> statement-breakpoint
CREATE INDEX "conflicts_property_open_idx" ON "conflicts" USING btree ("property_id","resolved_at");--> statement-breakpoint
CREATE UNIQUE INDEX "events_source_uid_unique" ON "events" USING btree ("property_id","source","external_uid");--> statement-breakpoint
CREATE INDEX "events_property_dates_idx" ON "events" USING btree ("property_id","start_date","end_date");--> statement-breakpoint
CREATE INDEX "events_property_status_idx" ON "events" USING btree ("property_id","status");--> statement-breakpoint
CREATE INDEX "sync_logs_property_started_idx" ON "sync_logs" USING btree ("property_id","started_at");--> statement-breakpoint
CREATE UNIQUE INDEX "sync_runs_single_running" ON "sync_runs" USING btree ("status") WHERE status = 'running';