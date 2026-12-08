CREATE INDEX IF NOT EXISTS "idx_board_members_user_id" ON "Board_Members" USING btree ("user_id" uuid_ops);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_stickers_user_created_date" ON "Stickers" USING btree ("user_created" uuid_ops,"date_created" timestamptz_ops);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_stickers_status_date_created" ON "Stickers" USING btree ("status" text_ops,"date_created" timestamptz_ops);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_borrelbar_claims_claimed_at" ON "borrelbar_claims" USING btree ("claimed_at" timestamptz_ops);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_committee_members_user_id" ON "committee_members" USING btree ("user_id" uuid_ops);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_committee_members_committee_id" ON "committee_members" USING btree ("committee_id" int4_ops);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_event_signups_directus_relations" ON "event_signups" USING btree ("directus_relations" uuid_ops);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_event_signups_payment_status_event" ON "event_signups" USING btree ("payment_status" text_ops,"event_id" int4_ops);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_event_signups_lower_email" ON "event_signups" USING btree (lower("participant_email"));--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_events_status_event_date" ON "events" USING btree ("status" text_ops,"event_date" date_ops);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_feature_flags_name" ON "feature_flags" USING btree ("name" text_ops);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_feature_flags_route_match" ON "feature_flags" USING btree ("route_match" text_ops);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_membership_history_user_changed" ON "membership_history" USING btree ("user_id" uuid_ops,"changed_at" timestamp_ops);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_pub_crawl_signups_event" ON "pub_crawl_signups" USING btree ("pub_crawl_event_id" int4_ops);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_pub_crawl_signups_directus_relations" ON "pub_crawl_signups" USING btree ("directus_relations" uuid_ops);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_pub_crawl_signups_payment_status" ON "pub_crawl_signups" USING btree ("payment_status" text_ops);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_trip_signups_trip_id" ON "trip_signups" USING btree ("trip_id" int4_ops);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_trip_signups_directus_relations" ON "trip_signups" USING btree ("directus_relations" uuid_ops);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_trips_status_start_date" ON "trips" USING btree ("status" text_ops,"start_date" date_ops);