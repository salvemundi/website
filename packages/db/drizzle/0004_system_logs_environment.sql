ALTER TABLE "hero_banners" DROP CONSTRAINT IF EXISTS "hero_banners_user_created_directus_users_id_fk";
--> statement-breakpoint
ALTER TABLE "system_logs" ADD COLUMN IF NOT EXISTS "environment" varchar(32);--> statement-breakpoint
ALTER TABLE "hero_banners" DROP COLUMN IF EXISTS "user_created";