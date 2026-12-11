CREATE TABLE IF NOT EXISTS "trip_groups" (
	"id" serial PRIMARY KEY NOT NULL,
	"trip_id" integer NOT NULL,
	"type" varchar(16) NOT NULL,
	"name" varchar(255) NOT NULL,
	"capacity" integer NOT NULL,
	"notes" text,
	"is_locked" boolean DEFAULT false NOT NULL,
	"display_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
ALTER TABLE "trip_signups" ADD COLUMN IF NOT EXISTS "room_id" integer;--> statement-breakpoint
ALTER TABLE "trip_signups" ADD COLUMN IF NOT EXISTS "bus_id" integer;--> statement-breakpoint
ALTER TABLE "trips" ADD COLUMN IF NOT EXISTS "allow_group_selection" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "trips" ADD COLUMN IF NOT EXISTS "show_group_members" boolean DEFAULT true NOT NULL;--> statement-breakpoint
DO $$
BEGIN
	IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'trip_groups_trip_id_trips_id_fk') THEN
		ALTER TABLE "trip_groups" ADD CONSTRAINT "trip_groups_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE cascade ON UPDATE no action;
	END IF;
END $$;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_trip_groups_trip_type" ON "trip_groups" USING btree ("trip_id","type");--> statement-breakpoint
DO $$
BEGIN
	IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'trip_signups_room_id_trip_groups_id_fk') THEN
		ALTER TABLE "trip_signups" ADD CONSTRAINT "trip_signups_room_id_trip_groups_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."trip_groups"("id") ON DELETE set null ON UPDATE no action;
	END IF;
END $$;--> statement-breakpoint
DO $$
BEGIN
	IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'trip_signups_bus_id_trip_groups_id_fk') THEN
		ALTER TABLE "trip_signups" ADD CONSTRAINT "trip_signups_bus_id_trip_groups_id_fk" FOREIGN KEY ("bus_id") REFERENCES "public"."trip_groups"("id") ON DELETE set null ON UPDATE no action;
	END IF;
END $$;
