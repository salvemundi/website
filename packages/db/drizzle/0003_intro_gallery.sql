CREATE TABLE IF NOT EXISTS "intro_gallery" (
	"id" serial PRIMARY KEY NOT NULL,
	"image" uuid NOT NULL,
	"alt" varchar(255),
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$
BEGIN
    ALTER TABLE "intro_gallery" ADD CONSTRAINT "intro_gallery_image_directus_files_id_fk" FOREIGN KEY ("image") REFERENCES "public"."directus_files"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_intro_gallery_sort" ON "intro_gallery" USING btree ("sort_order" int4_ops,"id" int4_ops);