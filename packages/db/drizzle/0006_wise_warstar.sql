DO $$
BEGIN
	IF to_regclass('public.camera_photographers') IS NOT NULL THEN
		IF EXISTS (
			SELECT 1 FROM information_schema.columns
			WHERE table_schema = 'public'
			  AND table_name = 'camera_requests'
			  AND column_name = 'proposed_photographer_id'
		) THEN
			EXECUTE $q$
				UPDATE "camera_requests" cr
				SET "proposed_photographer_user_id" = cp."user_id"
				FROM "camera_photographers" cp
				WHERE cr."proposed_photographer_id" = cp."id"
				  AND cr."proposed_photographer_user_id" IS NULL
				  AND cr."proposed_photographer_id" IS NOT NULL
			$q$;
		END IF;
		IF EXISTS (
			SELECT 1 FROM information_schema.columns
			WHERE table_schema = 'public'
			  AND table_name = 'camera_requests'
			  AND column_name = 'assigned_photographer_id'
		) THEN
			EXECUTE $q$
				UPDATE "camera_requests" cr
				SET "assigned_photographer_user_id" = cp."user_id"
				FROM "camera_photographers" cp
				WHERE cr."assigned_photographer_id" = cp."id"
				  AND cr."assigned_photographer_user_id" IS NULL
				  AND cr."assigned_photographer_id" IS NOT NULL
			$q$;
		END IF;
	END IF;
END $$;--> statement-breakpoint
ALTER TABLE "camera_requests" DROP CONSTRAINT IF EXISTS "camera_requests_proposed_photographer_fk";--> statement-breakpoint
ALTER TABLE "camera_requests" DROP CONSTRAINT IF EXISTS "camera_requests_assigned_photographer_fk";--> statement-breakpoint
ALTER TABLE "camera_requests" DROP COLUMN IF EXISTS "proposed_photographer_id";--> statement-breakpoint
ALTER TABLE "camera_requests" DROP COLUMN IF EXISTS "assigned_photographer_id";--> statement-breakpoint
ALTER TABLE IF EXISTS "camera_photographers" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP TABLE IF EXISTS "camera_photographers" CASCADE;
