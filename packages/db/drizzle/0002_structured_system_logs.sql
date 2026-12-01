ALTER TABLE "system_logs" ADD COLUMN IF NOT EXISTS "stream" varchar(32);--> statement-breakpoint
ALTER TABLE "system_logs" ADD COLUMN IF NOT EXISTS "domain" varchar(64);--> statement-breakpoint
ALTER TABLE "system_logs" ADD COLUMN IF NOT EXISTS "action" varchar(128);--> statement-breakpoint
ALTER TABLE "system_logs" ADD COLUMN IF NOT EXISTS "severity" varchar(20);--> statement-breakpoint
ALTER TABLE "system_logs" ADD COLUMN IF NOT EXISTS "outcome" varchar(20);--> statement-breakpoint
ALTER TABLE "system_logs" ADD COLUMN IF NOT EXISTS "actor_type" varchar(32);--> statement-breakpoint
ALTER TABLE "system_logs" ADD COLUMN IF NOT EXISTS "actor_id" varchar(255);--> statement-breakpoint
ALTER TABLE "system_logs" ADD COLUMN IF NOT EXISTS "actor_label" varchar(255);--> statement-breakpoint
ALTER TABLE "system_logs" ADD COLUMN IF NOT EXISTS "impersonated_by_id" varchar(255);--> statement-breakpoint
ALTER TABLE "system_logs" ADD COLUMN IF NOT EXISTS "impersonated_by_label" varchar(255);--> statement-breakpoint
ALTER TABLE "system_logs" ADD COLUMN IF NOT EXISTS "resource_type" varchar(64);--> statement-breakpoint
ALTER TABLE "system_logs" ADD COLUMN IF NOT EXISTS "resource_id" varchar(255);--> statement-breakpoint
ALTER TABLE "system_logs" ADD COLUMN IF NOT EXISTS "resource_label" varchar(255);--> statement-breakpoint
ALTER TABLE "system_logs" ADD COLUMN IF NOT EXISTS "summary" text;--> statement-breakpoint
ALTER TABLE "system_logs" ADD COLUMN IF NOT EXISTS "fingerprint" varchar(128);--> statement-breakpoint
ALTER TABLE "system_logs" ADD COLUMN IF NOT EXISTS "diff" jsonb;--> statement-breakpoint
ALTER TABLE "system_logs" ADD COLUMN IF NOT EXISTS "metadata" jsonb;--> statement-breakpoint
ALTER TABLE "system_logs" ADD COLUMN IF NOT EXISTS "resolved_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "system_logs" ADD COLUMN IF NOT EXISTS "resolved_by" varchar(255);--> statement-breakpoint
ALTER TABLE "system_logs" ADD COLUMN IF NOT EXISTS "resolution_note" text;--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN IF NOT EXISTS "membership_processed_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_system_logs_created_at" ON "system_logs" USING btree ("created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_system_logs_stream_created" ON "system_logs" USING btree ("stream","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_system_logs_domain_created" ON "system_logs" USING btree ("domain","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_system_logs_action" ON "system_logs" USING btree ("action");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_system_logs_severity_created" ON "system_logs" USING btree ("severity","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_system_logs_fingerprint" ON "system_logs" USING btree ("fingerprint");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_system_logs_resolved_at" ON "system_logs" USING btree ("resolved_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_system_logs_open_alerts" ON "system_logs" USING btree ("created_at" DESC NULLS LAST) WHERE stream = 'alert' AND acknowledged_at IS NULL AND resolved_at IS NULL;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_transactions_mollie_id" ON "transactions" USING btree ("mollie_id");--> statement-breakpoint
UPDATE "transactions" AS t
SET "membership_processed_at" = sub.processed_at
FROM (
	SELECT
		sl."payload"->>'payment_id' AS payment_id,
		MAX(COALESCE(sl."created_at" AT TIME ZONE 'UTC', NOW())) AS processed_at
	FROM "system_logs" AS sl
	WHERE sl."type" IN ('membership_renewal', 'membership_provisioning')
	  AND sl."status" = 'SUCCESS'
	  AND NULLIF(sl."payload"->>'payment_id', '') IS NOT NULL
	GROUP BY sl."payload"->>'payment_id'
) AS sub
WHERE t."mollie_id" = sub.payment_id
  AND t."membership_processed_at" IS NULL;--> statement-breakpoint
UPDATE "system_logs"
SET
	"stream" = CASE
		WHEN "status" IN ('ERROR', 'FAILED') OR "type" IN ('system_mail_error', 'system_provisioning_failed') THEN 'alert'
		WHEN "type" IN ('membership_renewal', 'membership_provisioning', 'system_sync_summary') THEN 'health'
		WHEN "type" IN (
			'email',
			'system_event_signup_payment',
			'system_pub_crawl_signup_payment',
			'system_trip_signup_payment',
			'system_webshop_preorder_payment',
			'admin_event_signup_checked_in',
			'admin_event_signup_checked_out',
			'admin_event_signup_scanned'
		) THEN 'telemetry'
		WHEN "type" LIKE 'admin_%' THEN 'audit'
		ELSE 'telemetry'
	END,
	"domain" = CASE
		WHEN "type" IN ('email', 'system_mail_error') THEN 'mail'
		WHEN "type" LIKE 'system_%_payment' THEN 'finance'
		WHEN "type" IN ('membership_renewal', 'membership_provisioning', 'system_sync_summary', 'system_provisioning_failed') THEN 'sync'
		WHEN "type" IN ('admin_impersonation_started', 'admin_impersonation_ended') THEN 'auth'
		WHEN "type" LIKE 'admin_activity_%' OR "type" LIKE 'admin_event_%' THEN 'activiteiten'
		WHEN "type" LIKE 'admin_trip_%' THEN 'reis'
		WHEN "type" LIKE 'admin_webshop_%' THEN 'webshop'
		WHEN "type" IN ('admin_membership_renewed', 'admin_member_profile_updated', 'admin_azure_membership_updated') THEN 'leden'
		WHEN "type" LIKE 'admin_vacancy_%' THEN 'vacatures'
		WHEN "type" IN ('admin_settings_change', 'admin_sticker_deleted') THEN 'systeem'
		ELSE 'systeem'
	END,
	"action" = CASE
		WHEN "type" = 'email' THEN 'mail.message.sent'
		WHEN "type" = 'system_mail_error' THEN 'mail.message.failed'
		WHEN "type" = 'system_event_signup_payment' THEN 'finance.payment.succeeded'
		WHEN "type" = 'system_pub_crawl_signup_payment' THEN 'finance.payment.succeeded'
		WHEN "type" = 'system_trip_signup_payment' THEN 'finance.payment.succeeded'
		WHEN "type" = 'system_webshop_preorder_payment' THEN 'finance.payment.succeeded'
		WHEN "type" = 'membership_renewal' THEN 'sync.membership.renewed'
		WHEN "type" = 'membership_provisioning' THEN 'sync.membership.provisioned'
		WHEN "type" = 'system_sync_summary' THEN 'sync.job.completed'
		WHEN "type" = 'system_provisioning_failed' THEN 'sync.membership.provisioning_failed'
		WHEN "type" = 'admin_impersonation_started' THEN 'auth.impersonation.started'
		WHEN "type" = 'admin_impersonation_ended' THEN 'auth.impersonation.ended'
		WHEN "type" = 'admin_event_signup_checked_in' THEN 'activiteiten.signup.checked_in'
		WHEN "type" = 'admin_event_signup_checked_out' THEN 'activiteiten.signup.checked_out'
		WHEN "type" = 'admin_event_signup_scanned' THEN 'activiteiten.signup.scanned'
		WHEN "type" = 'admin_activity_created' THEN 'activiteiten.activity.created'
		WHEN "type" = 'admin_activity_updated' THEN 'activiteiten.activity.updated'
		WHEN "type" = 'admin_activity_deleted' THEN 'activiteiten.activity.deleted'
		WHEN "type" = 'admin_event_signup_deleted' THEN 'activiteiten.signup.deleted'
		WHEN "type" = 'admin_event_signup_manual_created' THEN 'activiteiten.signup.manual_created'
		WHEN "type" = 'admin_event_bulk_mail_sent' THEN 'activiteiten.mail.bulk_sent'
		WHEN "type" = 'admin_trip_updated' THEN 'reis.trip.updated'
		WHEN "type" = 'admin_trip_visibility_toggled' THEN 'reis.trip.visibility_toggled'
		WHEN "type" = 'admin_trip_signup_status_updated' THEN 'reis.signup.status_updated'
		WHEN "type" = 'admin_trip_signup_activities_updated' THEN 'reis.signup.activities_updated'
		WHEN "type" = 'admin_trip_signup_updated' THEN 'reis.signup.updated'
		WHEN "type" = 'admin_trip_signup_deleted' THEN 'reis.signup.deleted'
		WHEN "type" = 'admin_webshop_product_created' THEN 'webshop.product.created'
		WHEN "type" = 'admin_webshop_product_updated' THEN 'webshop.product.updated'
		WHEN "type" = 'admin_webshop_drop_window_created' THEN 'webshop.drop_window.created'
		WHEN "type" = 'admin_webshop_drop_window_updated' THEN 'webshop.drop_window.updated'
		WHEN "type" = 'admin_webshop_drop_window_deleted' THEN 'webshop.drop_window.deleted'
		WHEN "type" = 'admin_webshop_order_picked_up_toggled' THEN 'webshop.order.picked_up_toggled'
		WHEN "type" = 'admin_membership_renewed' THEN 'leden.membership.renewed'
		WHEN "type" = 'admin_member_profile_updated' THEN 'leden.profile.updated'
		WHEN "type" = 'admin_azure_membership_updated' AND "status" IN ('ERROR', 'FAILED') THEN 'leden.azure_membership.failed'
		WHEN "type" = 'admin_azure_membership_updated' THEN 'leden.azure_membership.updated'
		WHEN "type" = 'admin_settings_change' THEN 'systeem.settings.updated'
		WHEN "type" = 'admin_sticker_deleted' THEN 'systeem.sticker.deleted'
		WHEN "type" = 'admin_vacancy_created' THEN 'vacatures.vacancy.created'
		WHEN "type" = 'admin_vacancy_updated' THEN 'vacatures.vacancy.updated'
		WHEN "type" = 'admin_vacancy_deleted' THEN 'vacatures.vacancy.deleted'
		ELSE 'systeem.legacy.' || LOWER(REGEXP_REPLACE("type", '[^a-zA-Z0-9_]+', '_', 'g'))
	END,
	"severity" = CASE
		WHEN "status" IN ('ERROR', 'FAILED') THEN 'error'
		WHEN "status" = 'WARNING' THEN 'warning'
		ELSE 'info'
	END,
	"outcome" = CASE
		WHEN "status" IN ('ERROR', 'FAILED') THEN 'failure'
		ELSE 'success'
	END,
	"actor_type" = CASE
		WHEN "type" LIKE 'system_%_payment' THEN 'webhook'
		WHEN "type" = 'system_sync_summary' THEN 'cron'
		WHEN "type" IN ('email', 'system_mail_error', 'membership_renewal', 'membership_provisioning', 'system_provisioning_failed') THEN 'service'
		WHEN "type" LIKE 'admin_%' THEN 'user'
		ELSE 'system'
	END,
	"actor_id" = COALESCE("actor_id", NULLIF(NULLIF("payload"->>'admin_id', ''), '[REDACTED_UUID]')),
	"actor_label" = COALESCE(
		"actor_label",
		NULLIF("payload"->>'admin_name', ''),
		CASE
			WHEN "type" LIKE 'system_%' OR "type" IN ('email', 'membership_renewal', 'membership_provisioning') THEN 'Systeem'
			ELSE NULL
		END
	),
	"summary" = COALESCE(
		"summary",
		NULLIF("payload"->>'details', ''),
		NULLIF("payload"->>'message', ''),
		NULLIF("payload"->>'errorMessage', ''),
		NULLIF("payload"->>'error', ''),
		CASE
			WHEN "type" = 'email' THEN 'E-mail verzonden'
			WHEN "type" = 'system_mail_error' THEN 'Fout bij verzenden van e-mail'
			WHEN "type" = 'system_event_signup_payment' THEN 'Activiteitbetaling verwerkt'
			WHEN "type" = 'system_pub_crawl_signup_payment' THEN 'Kroegentochtbetaling verwerkt'
			WHEN "type" = 'system_trip_signup_payment' THEN 'Reisbetaling verwerkt'
			WHEN "type" = 'system_webshop_preorder_payment' THEN 'Webshopbetaling verwerkt'
			WHEN "type" = 'membership_renewal' THEN 'Lidmaatschap automatisch verlengd'
			WHEN "type" = 'membership_provisioning' THEN 'Nieuw lid-account aangemaakt in Azure'
			WHEN "type" = 'system_sync_summary' THEN 'Azure-synchronisatie voltooid'
			WHEN "type" = 'system_provisioning_failed' THEN 'Aanmaken van lid-account mislukt'
			WHEN "type" = 'admin_impersonation_started' THEN 'Impersonatie gestart'
			WHEN "type" = 'admin_impersonation_ended' THEN 'Impersonatie beeindigd'
			WHEN "type" = 'admin_event_signup_checked_in' THEN 'Deelnemer ingecheckt bij activiteit'
			WHEN "type" = 'admin_event_signup_checked_out' THEN 'Deelnemer uitgecheckt bij activiteit'
			WHEN "type" = 'admin_event_signup_scanned' THEN 'QR-ticket gescand bij activiteit'
			WHEN "type" = 'admin_activity_created' THEN 'Activiteit aangemaakt'
			WHEN "type" = 'admin_activity_updated' THEN 'Activiteit bijgewerkt'
			WHEN "type" = 'admin_activity_deleted' THEN 'Activiteit verwijderd'
			WHEN "type" = 'admin_event_signup_deleted' THEN 'Activiteitinschrijving verwijderd'
			WHEN "type" = 'admin_event_signup_manual_created' THEN 'Handmatige activiteitinschrijving aangemaakt'
			WHEN "type" = 'admin_event_bulk_mail_sent' THEN 'Bulk-e-mail verzonden naar activiteitdeelnemers'
			WHEN "type" = 'admin_trip_updated' THEN 'Reis bijgewerkt'
			WHEN "type" = 'admin_trip_visibility_toggled' THEN 'Zichtbaarheid van reis gewijzigd'
			WHEN "type" = 'admin_trip_signup_status_updated' THEN 'Status van reisinschrijving bijgewerkt'
			WHEN "type" = 'admin_trip_signup_activities_updated' THEN 'Reisactiviteiten bijgewerkt'
			WHEN "type" = 'admin_trip_signup_updated' THEN 'Reisinschrijving bijgewerkt'
			WHEN "type" = 'admin_trip_signup_deleted' THEN 'Reisinschrijving verwijderd'
			WHEN "type" = 'admin_webshop_product_created' THEN 'Webshopproduct aangemaakt'
			WHEN "type" = 'admin_webshop_product_updated' THEN 'Webshopproduct bijgewerkt'
			WHEN "type" = 'admin_webshop_drop_window_created' THEN 'Webshop drop-window aangemaakt'
			WHEN "type" = 'admin_webshop_drop_window_updated' THEN 'Webshop drop-window bijgewerkt'
			WHEN "type" = 'admin_webshop_drop_window_deleted' THEN 'Webshop drop-window verwijderd'
			WHEN "type" = 'admin_webshop_order_picked_up_toggled' THEN 'Ophaalstatus van webshopbestelling gewijzigd'
			WHEN "type" = 'admin_membership_renewed' THEN 'Lidmaatschap handmatig verlengd'
			WHEN "type" = 'admin_member_profile_updated' THEN 'Lidprofiel bijgewerkt'
			WHEN "type" = 'admin_azure_membership_updated' AND "status" IN ('ERROR', 'FAILED') THEN 'Bijwerken van Azure-lidmaatschap mislukt'
			WHEN "type" = 'admin_azure_membership_updated' THEN 'Azure-lidmaatschap bijgewerkt'
			WHEN "type" = 'admin_settings_change' THEN 'Systeeminstellingen gewijzigd'
			WHEN "type" = 'admin_sticker_deleted' THEN 'Sticker verwijderd'
			WHEN "type" = 'admin_vacancy_created' THEN 'Vacature aangemaakt'
			WHEN "type" = 'admin_vacancy_updated' THEN 'Vacature bijgewerkt'
			WHEN "type" = 'admin_vacancy_deleted' THEN 'Vacature verwijderd'
			ELSE 'Legacy systeemlog: ' || "type"
		END
	)
WHERE "stream" IS NULL;
