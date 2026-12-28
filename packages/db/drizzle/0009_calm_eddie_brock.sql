ALTER TABLE "events" ADD COLUMN IF NOT EXISTS "show_signup_counter" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN IF NOT EXISTS "signup_counter_threshold_type" varchar(16);--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN IF NOT EXISTS "signup_counter_threshold_value" integer;
