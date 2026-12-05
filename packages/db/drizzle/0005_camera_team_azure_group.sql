ALTER TABLE "camera_requests" ADD COLUMN IF NOT EXISTS "proposed_photographer_user_id" uuid;--> statement-breakpoint
ALTER TABLE "camera_requests" ADD COLUMN IF NOT EXISTS "assigned_photographer_user_id" uuid;--> statement-breakpoint
DO $$
BEGIN
	IF NOT EXISTS (
		SELECT 1 FROM pg_constraint WHERE conname = 'camera_requests_proposed_photographer_user_fk'
	) THEN
		ALTER TABLE "camera_requests"
			ADD CONSTRAINT "camera_requests_proposed_photographer_user_fk"
			FOREIGN KEY ("proposed_photographer_user_id") REFERENCES "public"."directus_users"("id")
			ON DELETE set null ON UPDATE no action;
	END IF;
END $$;--> statement-breakpoint
DO $$
BEGIN
	IF NOT EXISTS (
		SELECT 1 FROM pg_constraint WHERE conname = 'camera_requests_assigned_photographer_user_fk'
	) THEN
		ALTER TABLE "camera_requests"
			ADD CONSTRAINT "camera_requests_assigned_photographer_user_fk"
			FOREIGN KEY ("assigned_photographer_user_id") REFERENCES "public"."directus_users"("id")
			ON DELETE set null ON UPDATE no action;
	END IF;
END $$;--> statement-breakpoint
INSERT INTO "committees" ("name", "azure_group_id", "is_visible")
SELECT 'Fotografie Events | Salve Mundi', 'ffe78b01-b471-41c3-8151-12f013ac0273', false
WHERE NOT EXISTS (
	SELECT 1 FROM "committees"
	WHERE "azure_group_id" = 'ffe78b01-b471-41c3-8151-12f013ac0273'
	   OR "name" = 'Fotografie Events | Salve Mundi'
);--> statement-breakpoint
UPDATE "camera_requests" cr
SET "proposed_photographer_user_id" = cp."user_id"
FROM "camera_photographers" cp
WHERE cr."proposed_photographer_id" = cp."id"
  AND cr."proposed_photographer_user_id" IS NULL
  AND cr."proposed_photographer_id" IS NOT NULL;--> statement-breakpoint
UPDATE "camera_requests" cr
SET "assigned_photographer_user_id" = cp."user_id"
FROM "camera_photographers" cp
WHERE cr."assigned_photographer_id" = cp."id"
  AND cr."assigned_photographer_user_id" IS NULL
  AND cr."assigned_photographer_id" IS NOT NULL;
