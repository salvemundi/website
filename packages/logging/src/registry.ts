import type {
  EventDefinition,
  EventSummaryContext,
  LegacyLogStatus,
  LogDomain,
  LogOutcome,
  LogSeverity,
  LogStream,
  NormalizedStatusResult,
} from './types';

function withTarget(base: string, ctx?: EventSummaryContext): string {
  const label = ctx?.resourceLabel?.trim() || ctx?.resourceId?.trim();
  return label ? `${base}: ${label}` : base;
}

function defineEvent<const TAction extends string>(
  action: TAction,
  stream: LogStream,
  domain: LogDomain,
  defaultSeverity: LogSeverity,
  defaultOutcome: LogOutcome,
  legacyType: string,
  fallbackSummary: string,
  describeFn?: (ctx?: EventSummaryContext) => string
): EventDefinition<TAction> {
  return {
    action,
    stream,
    domain,
    defaultSeverity,
    defaultOutcome,
    legacyType,
    describe: describeFn ?? ((ctx) => withTarget(fallbackSummary, ctx)),
  };
}

export const EVENT_REGISTRY = {
  // 1-39: Canonical M1 backfill actions
  'mail.message.sent': defineEvent(
    'mail.message.sent',
    'telemetry',
    'mail',
    'info',
    'success',
    'email',
    'E-mail verzonden'
  ),
  'mail.message.failed': defineEvent(
    'mail.message.failed',
    'alert',
    'mail',
    'error',
    'failure',
    'system_mail_error',
    'Fout bij verzenden van e-mail',
    (ctx) => {
      const base = withTarget('Fout bij verzenden van e-mail', ctx);
      return ctx?.errorMessage ? `${base} (${ctx.errorMessage})` : base;
    }
  ),
  'finance.payment.succeeded': defineEvent(
    'finance.payment.succeeded',
    'telemetry',
    'finance',
    'info',
    'success',
    'system_payment_succeeded',
    'Betaling verwerkt'
  ),
  'sync.membership.renewed': defineEvent(
    'sync.membership.renewed',
    'health',
    'sync',
    'info',
    'success',
    'membership_renewal',
    'Lidmaatschap automatisch verlengd'
  ),
  'sync.membership.provisioned': defineEvent(
    'sync.membership.provisioned',
    'health',
    'sync',
    'info',
    'success',
    'membership_provisioning',
    'Nieuw lid-account aangemaakt in Azure'
  ),
  'sync.job.completed': defineEvent(
    'sync.job.completed',
    'health',
    'sync',
    'info',
    'success',
    'system_sync_summary',
    'Azure-synchronisatie voltooid'
  ),
  'sync.membership.provisioning_failed': defineEvent(
    'sync.membership.provisioning_failed',
    'alert',
    'sync',
    'error',
    'failure',
    'system_provisioning_failed',
    'Aanmaken van lid-account mislukt'
  ),
  'auth.impersonation.started': defineEvent(
    'auth.impersonation.started',
    'audit',
    'auth',
    'info',
    'success',
    'admin_impersonation_started',
    'Impersonatie gestart'
  ),
  'auth.impersonation.ended': defineEvent(
    'auth.impersonation.ended',
    'audit',
    'auth',
    'info',
    'success',
    'admin_impersonation_ended',
    'Impersonatie beëindigd'
  ),
  'activiteiten.signup.checked_in': defineEvent(
    'activiteiten.signup.checked_in',
    'telemetry',
    'activiteiten',
    'info',
    'success',
    'admin_event_signup_checked_in',
    'Deelnemer ingecheckt bij activiteit'
  ),
  'activiteiten.signup.checked_out': defineEvent(
    'activiteiten.signup.checked_out',
    'telemetry',
    'activiteiten',
    'info',
    'success',
    'admin_event_signup_checked_out',
    'Deelnemer uitgecheckt bij activiteit'
  ),
  'activiteiten.signup.scanned': defineEvent(
    'activiteiten.signup.scanned',
    'telemetry',
    'activiteiten',
    'info',
    'success',
    'admin_event_signup_scanned',
    'QR-ticket gescand bij activiteit'
  ),
  'activiteiten.activity.created': defineEvent(
    'activiteiten.activity.created',
    'audit',
    'activiteiten',
    'info',
    'success',
    'admin_activity_created',
    'Activiteit aangemaakt'
  ),
  'activiteiten.activity.updated': defineEvent(
    'activiteiten.activity.updated',
    'audit',
    'activiteiten',
    'info',
    'success',
    'admin_activity_updated',
    'Activiteit bijgewerkt'
  ),
  'activiteiten.activity.deleted': defineEvent(
    'activiteiten.activity.deleted',
    'audit',
    'activiteiten',
    'warning',
    'success',
    'admin_activity_deleted',
    'Activiteit verwijderd'
  ),
  'activiteiten.signup.deleted': defineEvent(
    'activiteiten.signup.deleted',
    'audit',
    'activiteiten',
    'warning',
    'success',
    'admin_event_signup_deleted',
    'Activiteitinschrijving verwijderd'
  ),
  'activiteiten.signup.manual_created': defineEvent(
    'activiteiten.signup.manual_created',
    'audit',
    'activiteiten',
    'info',
    'success',
    'admin_event_signup_manual_created',
    'Handmatige activiteitinschrijving aangemaakt'
  ),
  'activiteiten.mail.bulk_sent': defineEvent(
    'activiteiten.mail.bulk_sent',
    'audit',
    'activiteiten',
    'info',
    'success',
    'admin_event_bulk_mail_sent',
    'Bulk-e-mail verzonden naar activiteitdeelnemers'
  ),
  'reis.trip.updated': defineEvent(
    'reis.trip.updated',
    'audit',
    'reis',
    'info',
    'success',
    'admin_trip_updated',
    'Reis bijgewerkt'
  ),
  'reis.trip.visibility_toggled': defineEvent(
    'reis.trip.visibility_toggled',
    'audit',
    'reis',
    'info',
    'success',
    'admin_trip_visibility_toggled',
    'Zichtbaarheid van reis gewijzigd'
  ),
  'reis.signup.status_updated': defineEvent(
    'reis.signup.status_updated',
    'audit',
    'reis',
    'info',
    'success',
    'admin_trip_signup_status_updated',
    'Status van reisinschrijving bijgewerkt'
  ),
  'reis.signup.activities_updated': defineEvent(
    'reis.signup.activities_updated',
    'audit',
    'reis',
    'info',
    'success',
    'admin_trip_signup_activities_updated',
    'Reisactiviteiten bijgewerkt'
  ),
  'reis.signup.updated': defineEvent(
    'reis.signup.updated',
    'audit',
    'reis',
    'info',
    'success',
    'admin_trip_signup_updated',
    'Reisinschrijving bijgewerkt'
  ),
  'reis.signup.deleted': defineEvent(
    'reis.signup.deleted',
    'audit',
    'reis',
    'warning',
    'success',
    'admin_trip_signup_deleted',
    'Reisinschrijving verwijderd'
  ),
  'webshop.product.created': defineEvent(
    'webshop.product.created',
    'audit',
    'webshop',
    'info',
    'success',
    'admin_webshop_product_created',
    'Webshopproduct aangemaakt'
  ),
  'webshop.product.updated': defineEvent(
    'webshop.product.updated',
    'audit',
    'webshop',
    'info',
    'success',
    'admin_webshop_product_updated',
    'Webshopproduct bijgewerkt'
  ),
  'webshop.drop_window.created': defineEvent(
    'webshop.drop_window.created',
    'audit',
    'webshop',
    'info',
    'success',
    'admin_webshop_drop_window_created',
    'Webshop drop-window aangemaakt'
  ),
  'webshop.drop_window.updated': defineEvent(
    'webshop.drop_window.updated',
    'audit',
    'webshop',
    'info',
    'success',
    'admin_webshop_drop_window_updated',
    'Webshop drop-window bijgewerkt'
  ),
  'webshop.drop_window.deleted': defineEvent(
    'webshop.drop_window.deleted',
    'audit',
    'webshop',
    'warning',
    'success',
    'admin_webshop_drop_window_deleted',
    'Webshop drop-window verwijderd'
  ),
  'webshop.order.picked_up_toggled': defineEvent(
    'webshop.order.picked_up_toggled',
    'audit',
    'webshop',
    'info',
    'success',
    'admin_webshop_order_picked_up_toggled',
    'Ophaalstatus van webshopbestelling gewijzigd'
  ),
  'leden.membership.renewed': defineEvent(
    'leden.membership.renewed',
    'audit',
    'leden',
    'info',
    'success',
    'admin_membership_renewed',
    'Lidmaatschap handmatig verlengd'
  ),
  'leden.profile.updated': defineEvent(
    'leden.profile.updated',
    'audit',
    'leden',
    'info',
    'success',
    'admin_member_profile_updated',
    'Lidprofiel bijgewerkt'
  ),
  'leden.azure_membership.failed': defineEvent(
    'leden.azure_membership.failed',
    'alert',
    'leden',
    'error',
    'failure',
    'admin_azure_membership_updated',
    'Bijwerken van Azure-lidmaatschap mislukt'
  ),
  'leden.azure_membership.updated': defineEvent(
    'leden.azure_membership.updated',
    'audit',
    'leden',
    'info',
    'success',
    'admin_azure_membership_updated',
    'Azure-lidmaatschap bijgewerkt'
  ),
  'systeem.settings.updated': defineEvent(
    'systeem.settings.updated',
    'audit',
    'systeem',
    'info',
    'success',
    'admin_settings_change',
    'Systeeminstellingen gewijzigd'
  ),
  'systeem.sticker.deleted': defineEvent(
    'systeem.sticker.deleted',
    'audit',
    'systeem',
    'warning',
    'success',
    'admin_sticker_deleted',
    'Sticker verwijderd'
  ),
  'vacatures.vacancy.created': defineEvent(
    'vacatures.vacancy.created',
    'audit',
    'vacatures',
    'info',
    'success',
    'admin_vacancy_created',
    'Vacature aangemaakt'
  ),
  'vacatures.vacancy.updated': defineEvent(
    'vacatures.vacancy.updated',
    'audit',
    'vacatures',
    'info',
    'success',
    'admin_vacancy_updated',
    'Vacature bijgewerkt'
  ),
  'vacatures.vacancy.deleted': defineEvent(
    'vacatures.vacancy.deleted',
    'audit',
    'vacatures',
    'warning',
    'success',
    'admin_vacancy_deleted',
    'Vacature verwijderd'
  ),

  // 40-46: Additional microservice actions
  'finance.payment.failed': defineEvent(
    'finance.payment.failed',
    'alert',
    'finance',
    'error',
    'failure',
    'system_payment_failed',
    'Betaling verwerken mislukt'
  ),
  'finance.webhook.failed': defineEvent(
    'finance.webhook.failed',
    'alert',
    'finance',
    'error',
    'failure',
    'system_finance_webhook_failed',
    'Verwerken van betaalwebhook mislukt'
  ),
  'finance.directus_retry.exhausted': defineEvent(
    'finance.directus_retry.exhausted',
    'alert',
    'finance',
    'error',
    'failure',
    'system_directus_retry_exhausted',
    'Directus-herpogingen voor betaling uitgeput'
  ),
  'sync.job.failed': defineEvent(
    'sync.job.failed',
    'alert',
    'sync',
    'error',
    'failure',
    'system_sync_summary',
    'Azure-synchronisatie mislukt'
  ),
  'sync.membership.renewal_failed': defineEvent(
    'sync.membership.renewal_failed',
    'alert',
    'sync',
    'error',
    'failure',
    'system_membership_renewal_failed',
    'Automatische verlenging van lidmaatschap mislukt'
  ),
  'sync.event.processing_failed': defineEvent(
    'sync.event.processing_failed',
    'alert',
    'sync',
    'error',
    'failure',
    'system_sync_event_failed',
    'Verwerken van synchronisatie-event mislukt'
  ),
  'mail.queue.corrupt_task': defineEvent(
    'mail.queue.corrupt_task',
    'alert',
    'mail',
    'warning',
    'failure',
    'system_mail_corrupt_task',
    'Corrupte e-mailtaak aangetroffen in wachtrij'
  ),

  // 47-66: Additional frontend actions covering all 67 call sites
  'vacatures.submission.approved': defineEvent(
    'vacatures.submission.approved',
    'audit',
    'vacatures',
    'info',
    'success',
    'admin_vacancy_submission_approved',
    'Vacature-inzending goedgekeurd'
  ),
  'vacatures.submission.rejected': defineEvent(
    'vacatures.submission.rejected',
    'audit',
    'vacatures',
    'info',
    'success',
    'admin_vacancy_submission_rejected',
    'Vacature-inzending afgewezen'
  ),
  'vacatures.submission.deleted': defineEvent(
    'vacatures.submission.deleted',
    'audit',
    'vacatures',
    'warning',
    'success',
    'admin_vacancy_submission_deleted',
    'Vacature-inzending verwijderd'
  ),
  'webshop.product.deleted': defineEvent(
    'webshop.product.deleted',
    'audit',
    'webshop',
    'warning',
    'success',
    'admin_webshop_product_deleted',
    'Webshopproduct verwijderd'
  ),
  'webshop.preorder.status_updated': defineEvent(
    'webshop.preorder.status_updated',
    'audit',
    'webshop',
    'info',
    'success',
    'admin_webshop_preorder_status_updated',
    'Status van webshop pre-order bijgewerkt'
  ),
  'activiteiten.activity.create_failed': defineEvent(
    'activiteiten.activity.create_failed',
    'alert',
    'activiteiten',
    'error',
    'failure',
    'system_activity_create_failed',
    'Aanmaken van activiteit mislukt'
  ),
  'activiteiten.activity.update_failed': defineEvent(
    'activiteiten.activity.update_failed',
    'alert',
    'activiteiten',
    'error',
    'failure',
    'system_activity_update_failed',
    'Bijwerken van activiteit mislukt'
  ),
  'activiteiten.activity.image_updated': defineEvent(
    'activiteiten.activity.image_updated',
    'audit',
    'activiteiten',
    'info',
    'success',
    'admin_activity_image_updated',
    'Afbeelding van activiteit bijgewerkt'
  ),
  'activiteiten.signup.delete_failed': defineEvent(
    'activiteiten.signup.delete_failed',
    'alert',
    'activiteiten',
    'error',
    'failure',
    'system_event_signup_delete_failed',
    'Verwijderen van activiteitinschrijving mislukt'
  ),
  'activiteiten.signup.create_failed': defineEvent(
    'activiteiten.signup.create_failed',
    'alert',
    'activiteiten',
    'error',
    'failure',
    'system_activity_signup_failed',
    'Aanmaken van activiteitinschrijving mislukt'
  ),
  'activiteiten.signup.checkin_rollback': defineEvent(
    'activiteiten.signup.checkin_rollback',
    'alert',
    'activiteiten',
    'error',
    'failure',
    'system_event_signup_checkin_rollback',
    'Check-in bij activiteit teruggedraaid'
  ),
  'reis.trip.created': defineEvent(
    'reis.trip.created',
    'audit',
    'reis',
    'info',
    'success',
    'admin_trip_created',
    'Reis aangemaakt'
  ),
  'reis.trip.deleted': defineEvent(
    'reis.trip.deleted',
    'audit',
    'reis',
    'warning',
    'success',
    'admin_trip_deleted',
    'Reis verwijderd'
  ),
  'reis.group.created': defineEvent(
    'reis.group.created',
    'audit',
    'reis',
    'info',
    'success',
    'reis_group_created',
    'Reisgroep (kamer/bus) aangemaakt'
  ),
  'reis.group.updated': defineEvent(
    'reis.group.updated',
    'audit',
    'reis',
    'info',
    'success',
    'reis_group_updated',
    'Reisgroep (kamer/bus) bijgewerkt'
  ),
  'reis.group.deleted': defineEvent(
    'reis.group.deleted',
    'audit',
    'reis',
    'warning',
    'success',
    'reis_group_deleted',
    'Reisgroep (kamer/bus) verwijderd'
  ),
  'reis.group.assigned': defineEvent(
    'reis.group.assigned',
    'audit',
    'reis',
    'info',
    'success',
    'reis_group_assigned',
    'Deelnemer aan kamer/bus toegewezen'
  ),
  'reis.group.mail_sent': defineEvent(
    'reis.group.mail_sent',
    'audit',
    'reis',
    'info',
    'success',
    'reis_group_mail_sent',
    'Persoonlijke kamer-/busindeling gemaild naar reisdeelnemers'
  ),
  'reis.mail.failed': defineEvent(
    'reis.mail.failed',
    'alert',
    'reis',
    'error',
    'failure',
    'system_mail_error',
    'Verzenden van reis-e-mail mislukt'
  ),
  'activiteiten.mail.failed': defineEvent(
    'activiteiten.mail.failed',
    'alert',
    'activiteiten',
    'error',
    'failure',
    'system_mail_error',
    'Verzenden van activiteit-e-mail mislukt'
  ),
  'leden.membership.reminder_sent': defineEvent(
    'leden.membership.reminder_sent',
    'audit',
    'leden',
    'info',
    'success',
    'admin_membership_reminder_sent',
    'Lidmaatschapsherinnering verzonden'
  ),
  'leden.membership.reminder_failed': defineEvent(
    'leden.membership.reminder_failed',
    'alert',
    'leden',
    'error',
    'failure',
    'admin_membership_reminder_sent',
    'Verzenden van lidmaatschapsherinnering mislukt'
  ),
  'leden.azure_membership.provisioned': defineEvent(
    'leden.azure_membership.provisioned',
    'audit',
    'leden',
    'info',
    'success',
    'admin_azure_provisioning',
    'Azure-lidmaatschap aangemaakt'
  ),
  'leden.signup.approved': defineEvent(
    'leden.signup.approved',
    'audit',
    'leden',
    'info',
    'success',
    'admin_signup_approved',
    'Lidaanmelding goedgekeurd'
  ),
  'leden.signup.rejected': defineEvent(
    'leden.signup.rejected',
    'audit',
    'leden',
    'info',
    'success',
    'admin_signup_rejected',
    'Lidaanmelding afgewezen'
  ),

  // 67-69: Optional frontend actions
  'webshop.product.toggled': defineEvent(
    'webshop.product.toggled',
    'audit',
    'webshop',
    'info',
    'success',
    'admin_webshop_product_toggled',
    'Zichtbaarheid van webshopproduct gewijzigd'
  ),
  'systeem.sticker.updated': defineEvent(
    'systeem.sticker.updated',
    'audit',
    'systeem',
    'info',
    'success',
    'admin_sticker_updated',
    'Sticker bijgewerkt'
  ),
  'systeem.feature_flag.toggled': defineEvent(
    'systeem.feature_flag.toggled',
    'audit',
    'systeem',
    'info',
    'success',
    'admin_feature_flag_toggled',
    'Feature flag gewijzigd'
  ),

  // 70-86: Committee admin actions, member failure alerts, and user-facing frontend/server errors
  'commissies.committee.updated': defineEvent(
    'commissies.committee.updated',
    'audit',
    'commissies',
    'info',
    'success',
    'admin_committee_updated',
    'Commissiegegevens bijgewerkt'
  ),
  'commissies.committee.update_failed': defineEvent(
    'commissies.committee.update_failed',
    'alert',
    'commissies',
    'error',
    'failure',
    'admin_committee_update_failed',
    'Bijwerken van commissiegegevens mislukt'
  ),
  'commissies.member.added': defineEvent(
    'commissies.member.added',
    'audit',
    'commissies',
    'info',
    'success',
    'admin_committee_member_added',
    'Lid toegevoegd aan commissie'
  ),
  'commissies.member.add_failed': defineEvent(
    'commissies.member.add_failed',
    'alert',
    'commissies',
    'error',
    'failure',
    'admin_committee_member_add_failed',
    'Toevoegen van commissielid mislukt'
  ),
  'commissies.member.removed': defineEvent(
    'commissies.member.removed',
    'audit',
    'commissies',
    'warning',
    'success',
    'admin_committee_member_removed',
    'Lid verwijderd uit commissie'
  ),
  'commissies.member.remove_failed': defineEvent(
    'commissies.member.remove_failed',
    'alert',
    'commissies',
    'error',
    'failure',
    'admin_committee_member_remove_failed',
    'Verwijderen van commissielid mislukt'
  ),
  'commissies.leader.updated': defineEvent(
    'commissies.leader.updated',
    'audit',
    'commissies',
    'info',
    'success',
    'admin_committee_leader_updated',
    'Commissieleider-status gewijzigd'
  ),
  'commissies.leader.update_failed': defineEvent(
    'commissies.leader.update_failed',
    'alert',
    'commissies',
    'error',
    'failure',
    'admin_committee_leader_update_failed',
    'Wijzigen van commissieleider-status mislukt'
  ),
  'leden.membership.renew_failed': defineEvent(
    'leden.membership.renew_failed',
    'alert',
    'leden',
    'error',
    'failure',
    'admin_membership_renew_failed',
    'Handmatig verlengen van lidmaatschap mislukt'
  ),
  'leden.azure_membership.provision_failed': defineEvent(
    'leden.azure_membership.provision_failed',
    'alert',
    'leden',
    'error',
    'failure',
    'admin_azure_provisioning_failed',
    'Aanmaken van Azure-lidmaatschap mislukt'
  ),
  'leden.profile.update_failed': defineEvent(
    'leden.profile.update_failed',
    'alert',
    'leden',
    'error',
    'failure',
    'admin_member_profile_update_failed',
    'Bijwerken van lidprofiel mislukt'
  ),
  'frontend.client_error.runtime': defineEvent(
    'frontend.client_error.runtime',
    'alert',
    'frontend',
    'error',
    'failure',
    'client_runtime_error',
    'Client runtime-fout opgetreden'
  ),
  'frontend.client_error.boundary': defineEvent(
    'frontend.client_error.boundary',
    'alert',
    'frontend',
    'error',
    'failure',
    'client_error_boundary',
    'Client error-boundary geactiveerd'
  ),
  'frontend.client_error.unhandled_rejection': defineEvent(
    'frontend.client_error.unhandled_rejection',
    'alert',
    'frontend',
    'error',
    'failure',
    'client_unhandled_rejection',
    'Onafgevangen Promise-fout op client'
  ),
  'frontend.client_error.chunk_load': defineEvent(
    'frontend.client_error.chunk_load',
    'alert',
    'frontend',
    'error',
    'failure',
    'client_chunk_load_error',
    'Client-chunk kon niet geladen worden'
  ),
  'systeem.server.error': defineEvent(
    'systeem.server.error',
    'alert',
    'systeem',
    'error',
    'failure',
    'system_server_error',
    'Onafgevangen serverfout bij verzoek'
  ),
  'systeem.action.error': defineEvent(
    'systeem.action.error',
    'alert',
    'systeem',
    'error',
    'failure',
    'system_action_error',
    'Onverwachte fout in server-actie'
  ),
  'systeem.server.console_error': defineEvent(
    'systeem.server.console_error',
    'telemetry',
    'systeem',
    'error',
    'failure',
    'system_console_error',
    'Serverfout gelogd'
  ),
  'frontend.client_error.console_error': defineEvent(
    'frontend.client_error.console_error',
    'telemetry',
    'frontend',
    'error',
    'failure',
    'client_console_error',
    'Client console-fout opgetreden'
  ),
  'camera.request.scheduled': defineEvent(
    'camera.request.scheduled',
    'audit',
    'camera',
    'info',
    'success',
    'beheer_camera_request_scheduled',
    'Camera-aanvraag handmatig ingepland'
  ),
  'camera.request.schedule_failed': defineEvent(
    'camera.request.schedule_failed',
    'alert',
    'camera',
    'error',
    'failure',
    'beheer_camera_request_schedule_failed',
    'Handmatig inplannen van camera-aanvraag mislukt'
  ),
  'camera.request.updated': defineEvent(
    'camera.request.updated',
    'audit',
    'camera',
    'info',
    'success',
    'beheer_camera_request_updated',
    'Camera-aanvraag bijgewerkt'
  ),
  'camera.request.update_failed': defineEvent(
    'camera.request.update_failed',
    'alert',
    'camera',
    'error',
    'failure',
    'beheer_camera_request_update_failed',
    'Bijwerken van camera-aanvraag mislukt'
  ),
  'camera.request.requester_updated': defineEvent(
    'camera.request.requester_updated',
    'audit',
    'camera',
    'info',
    'success',
    'beheer_camera_requester_updated',
    'Aanvrager van camera-aanvraag gewijzigd'
  ),
  'camera.request.requester_update_failed': defineEvent(
    'camera.request.requester_update_failed',
    'alert',
    'camera',
    'error',
    'failure',
    'beheer_camera_requester_update_failed',
    'Wijzigen van aanvrager mislukt'
  ),
  'camera.request.photo_status_updated': defineEvent(
    'camera.request.photo_status_updated',
    'audit',
    'camera',
    'info',
    'success',
    'beheer_camera_photo_status_updated',
    'Foto-status van evenement bijgewerkt'
  ),
  'camera.request.photo_status_update_failed': defineEvent(
    'camera.request.photo_status_update_failed',
    'alert',
    'camera',
    'error',
    'failure',
    'beheer_camera_photo_status_update_failed',
    'Bijwerken van foto-status mislukt'
  ),
  'camera.loan.created': defineEvent(
    'camera.loan.created',
    'audit',
    'camera',
    'info',
    'success',
    'beheer_camera_loan_created',
    'Camera uitgegeven'
  ),
  'camera.loan.create_failed': defineEvent(
    'camera.loan.create_failed',
    'alert',
    'camera',
    'error',
    'failure',
    'beheer_camera_loan_create_failed',
    'Uitgeven van camera mislukt'
  ),
  'camera.loan.returned': defineEvent(
    'camera.loan.returned',
    'audit',
    'camera',
    'info',
    'success',
    'beheer_camera_loan_returned',
    'Camera teruggebracht'
  ),
  'camera.loan.return_failed': defineEvent(
    'camera.loan.return_failed',
    'alert',
    'camera',
    'error',
    'failure',
    'beheer_camera_loan_return_failed',
    'Registreren van retour mislukt'
  ),
  'infra.redis.circuit_opened': defineEvent(
    'infra.redis.circuit_opened',
    'alert',
    'infra',
    'critical',
    'failure',
    'infra_redis_circuit_opened',
    'Redis circuit breaker geopend'
  ),
  'cobo.event.created': defineEvent(
    'cobo.event.created',
    'audit',
    'cobo',
    'info',
    'success',
    'beheer_cobo_event_created',
    'CoBo-evenement aangemaakt'
  ),
  'cobo.event.updated': defineEvent(
    'cobo.event.updated',
    'audit',
    'cobo',
    'info',
    'success',
    'beheer_cobo_event_updated',
    'CoBo-evenement bijgewerkt'
  ),
  'cobo.preference.updated': defineEvent(
    'cobo.preference.updated',
    'audit',
    'cobo',
    'info',
    'success',
    'beheer_cobo_preference_updated',
    'CoBo-voorkeuren bestuurslid bijgewerkt'
  ),
  'cobo.guest_board.added': defineEvent(
    'cobo.guest_board.added',
    'audit',
    'cobo',
    'info',
    'success',
    'beheer_cobo_guest_board_added',
    'Gastbestuur toegevoegd aan CoBo'
  ),
  'cobo.guest_board.status_updated': defineEvent(
    'cobo.guest_board.status_updated',
    'audit',
    'cobo',
    'info',
    'success',
    'beheer_cobo_guest_board_status_updated',
    'Status van CoBo-gastbestuur bijgewerkt'
  ),
  'cobo.guest_board.reordered': defineEvent(
    'cobo.guest_board.reordered',
    'audit',
    'cobo',
    'info',
    'success',
    'beheer_cobo_guest_board_reordered',
    'Volgorde van CoBo-gastbesturen gewijzigd'
  ),
  'cobo.guest_board.deleted': defineEvent(
    'cobo.guest_board.deleted',
    'audit',
    'cobo',
    'warning',
    'success',
    'beheer_cobo_guest_board_deleted',
    'Gastbestuur verwijderd uit CoBo'
  ),
  'finance.coupon.created': defineEvent(
    'finance.coupon.created',
    'audit',
    'finance',
    'info',
    'success',
    'beheer_coupon_created',
    'Kortingscode aangemaakt'
  ),
  'finance.coupon.deleted': defineEvent(
    'finance.coupon.deleted',
    'audit',
    'finance',
    'warning',
    'success',
    'beheer_coupon_deleted',
    'Kortingscode verwijderd'
  ),
  'finance.coupon.toggled': defineEvent(
    'finance.coupon.toggled',
    'audit',
    'finance',
    'info',
    'success',
    'beheer_coupon_toggled',
    'Status van kortingscode gewijzigd'
  ),
  'webshop.media.uploaded': defineEvent(
    'webshop.media.uploaded',
    'audit',
    'webshop',
    'info',
    'success',
    'beheer_webshop_media_uploaded',
    'Webshop-afbeelding geüpload'
  ),
  'systeem.automation.toggled': defineEvent(
    'systeem.automation.toggled',
    'audit',
    'systeem',
    'info',
    'success',
    'beheer_automation_toggled',
    'Automatisering-instelling gewijzigd'
  ),
  'systeem.alert.acknowledged': defineEvent(
    'systeem.alert.acknowledged',
    'audit',
    'systeem',
    'info',
    'success',
    'beheer_alert_acknowledged',
    'Melding gemarkeerd als gezien'
  ),
  'systeem.alert.resolved': defineEvent(
    'systeem.alert.resolved',
    'audit',
    'systeem',
    'info',
    'success',
    'beheer_alert_resolved',
    'Melding opgelost'
  ),
  'systeem.alert.resolved_all': defineEvent(
    'systeem.alert.resolved_all',
    'audit',
    'systeem',
    'info',
    'success',
    'beheer_alert_resolved_all',
    'Alle openstaande meldingen opgelost'
  ),
  'sync.job.triggered': defineEvent(
    'sync.job.triggered',
    'audit',
    'sync',
    'info',
    'success',
    'beheer_sync_job_triggered',
    'Azure-synchronisatie handmatig gestart'
  ),
  'sync.job.stopped': defineEvent(
    'sync.job.stopped',
    'audit',
    'sync',
    'warning',
    'success',
    'beheer_sync_job_stopped',
    'Azure-synchronisatie gestopt'
  ),
  'sync.job.reset': defineEvent(
    'sync.job.reset',
    'audit',
    'sync',
    'warning',
    'success',
    'beheer_sync_job_reset',
    'Azure-synchronisatiestatus gereset'
  ),
  'reis.activity.created': defineEvent(
    'reis.activity.created',
    'audit',
    'reis',
    'info',
    'success',
    'beheer_trip_activity_created',
    'Reisactiviteit aangemaakt'
  ),
  'reis.activity.updated': defineEvent(
    'reis.activity.updated',
    'audit',
    'reis',
    'info',
    'success',
    'beheer_trip_activity_updated',
    'Reisactiviteit bijgewerkt'
  ),
  'reis.activity.deleted': defineEvent(
    'reis.activity.deleted',
    'audit',
    'reis',
    'warning',
    'success',
    'beheer_trip_activity_deleted',
    'Reisactiviteit verwijderd'
  ),
  'reis.mail.payment_sent': defineEvent(
    'reis.mail.payment_sent',
    'audit',
    'reis',
    'info',
    'success',
    'beheer_trip_payment_mail_sent',
    'Betaalverzoek verzonden voor reis'
  ),
  'reis.mail.bulk_sent': defineEvent(
    'reis.mail.bulk_sent',
    'audit',
    'reis',
    'info',
    'success',
    'beheer_trip_bulk_mail_sent',
    'Bulk-e-mail verzonden naar reisdeelnemers'
  ),
  'reis.mail.bulk_payment_sent': defineEvent(
    'reis.mail.bulk_payment_sent',
    'audit',
    'reis',
    'info',
    'success',
    'beheer_trip_bulk_payment_mail_sent',
    'Bulk-betaalverzoeken verzonden voor reis'
  ),
  'nda.settings.secretary_updated': defineEvent(
    'nda.settings.secretary_updated',
    'audit',
    'nda',
    'info',
    'success',
    'beheer_nda_secretary_updated',
    'NDA-secretaris bijgewerkt'
  ),
  'nda.settings.status_toggled': defineEvent(
    'nda.settings.status_toggled',
    'audit',
    'nda',
    'info',
    'success',
    'beheer_nda_status_toggled',
    'Status van NDA-systeem gewijzigd'
  ),
  'nda.template.uploaded': defineEvent(
    'nda.template.uploaded',
    'audit',
    'nda',
    'info',
    'success',
    'beheer_nda_template_uploaded',
    'NDA-sjabloon geüpload'
  ),
  'nda.template.layout_saved': defineEvent(
    'nda.template.layout_saved',
    'audit',
    'nda',
    'info',
    'success',
    'beheer_nda_layout_saved',
    'Handtekening-layout van NDA opgeslagen'
  ),
  'nda.template.confirmed': defineEvent(
    'nda.template.confirmed',
    'audit',
    'nda',
    'info',
    'success',
    'beheer_nda_template_confirmed',
    'NDA-sjabloon bevestigd'
  ),
  'nda.signature.sent': defineEvent(
    'nda.signature.sent',
    'audit',
    'nda',
    'info',
    'success',
    'beheer_nda_signature_sent',
    'NDA-uitnodigingen verzonden naar commissieleden'
  ),
  'nda.signature.invite_resent': defineEvent(
    'nda.signature.invite_resent',
    'audit',
    'nda',
    'info',
    'success',
    'beheer_nda_invite_resent',
    'NDA-uitnodiging opnieuw verzonden'
  ),
  'nda.signature.renewal_reminded': defineEvent(
    'nda.signature.renewal_reminded',
    'audit',
    'nda',
    'info',
    'success',
    'beheer_nda_renewal_reminded',
    'NDA-verlengingsherinnering verzonden'
  ),
  'nda.signature.historical_recorded': defineEvent(
    'nda.signature.historical_recorded',
    'audit',
    'nda',
    'info',
    'success',
    'beheer_nda_historical_recorded',
    'Historische NDA-ondertekening geregistreerd'
  ),
  'nda.signature.expiry_checked': defineEvent(
    'nda.signature.expiry_checked',
    'audit',
    'nda',
    'info',
    'success',
    'beheer_nda_expiry_checked',
    'Verloopcheck voor NDA-ondertekeningen uitgevoerd'
  ),
  'intro.confidant.saved': defineEvent(
    'intro.confidant.saved',
    'audit',
    'intro',
    'info',
    'success',
    'beheer_intro_confidant_saved',
    'Intro-vertrouwenspersoon opgeslagen'
  ),
  'intro.confidant.deleted': defineEvent(
    'intro.confidant.deleted',
    'audit',
    'intro',
    'warning',
    'success',
    'beheer_intro_confidant_deleted',
    'Intro-vertrouwenspersoon verwijderd'
  ),
  'intro.confidant.image_uploaded': defineEvent(
    'intro.confidant.image_uploaded',
    'audit',
    'intro',
    'info',
    'success',
    'beheer_intro_confidant_image_uploaded',
    'Foto van intro-vertrouwenspersoon geüpload'
  ),
  'intro.gallery.uploaded': defineEvent(
    'intro.gallery.uploaded',
    'audit',
    'intro',
    'info',
    'success',
    'beheer_intro_gallery_uploaded',
    'Intro-sfeerfoto geüpload'
  ),
  'intro.gallery.updated': defineEvent(
    'intro.gallery.updated',
    'audit',
    'intro',
    'info',
    'success',
    'beheer_intro_gallery_updated',
    'Intro-sfeerfoto bijgewerkt'
  ),
  'intro.gallery.reordered': defineEvent(
    'intro.gallery.reordered',
    'audit',
    'intro',
    'info',
    'success',
    'beheer_intro_gallery_reordered',
    'Volgorde van intro-sfeerfoto\'s gewijzigd'
  ),
  'intro.gallery.deleted': defineEvent(
    'intro.gallery.deleted',
    'audit',
    'intro',
    'warning',
    'success',
    'beheer_intro_gallery_deleted',
    'Intro-sfeerfoto verwijderd'
  ),
  'intro.group.created': defineEvent(
    'intro.group.created',
    'audit',
    'intro',
    'info',
    'success',
    'beheer_intro_group_created',
    'Intro-groepje aangemaakt'
  ),
  'intro.group.updated': defineEvent(
    'intro.group.updated',
    'audit',
    'intro',
    'info',
    'success',
    'beheer_intro_group_updated',
    'Intro-groepje bijgewerkt'
  ),
  'intro.group.deleted': defineEvent(
    'intro.group.deleted',
    'audit',
    'intro',
    'warning',
    'success',
    'beheer_intro_group_deleted',
    'Intro-groepje verwijderd'
  ),
  'intro.group.leader_added': defineEvent(
    'intro.group.leader_added',
    'audit',
    'intro',
    'info',
    'success',
    'beheer_intro_group_leader_added',
    'Intro-ouder gekoppeld aan groepje'
  ),
  'intro.group.leader_removed': defineEvent(
    'intro.group.leader_removed',
    'audit',
    'intro',
    'warning',
    'success',
    'beheer_intro_group_leader_removed',
    'Intro-ouder losgekoppeld van groepje'
  ),
  'intro.planning.saved': defineEvent(
    'intro.planning.saved',
    'audit',
    'intro',
    'info',
    'success',
    'beheer_intro_planning_saved',
    'Intro-planningitem opgeslagen'
  ),
  'intro.planning.deleted': defineEvent(
    'intro.planning.deleted',
    'audit',
    'intro',
    'warning',
    'success',
    'beheer_intro_planning_deleted',
    'Intro-planningitem verwijderd'
  ),
  'intro.planning.image_uploaded': defineEvent(
    'intro.planning.image_uploaded',
    'audit',
    'intro',
    'info',
    'success',
    'beheer_intro_planning_image_uploaded',
    'Intro-planningafbeelding geüpload'
  ),
  'intro.planning.image_removed': defineEvent(
    'intro.planning.image_removed',
    'audit',
    'intro',
    'warning',
    'success',
    'beheer_intro_planning_image_removed',
    'Intro-planningafbeelding verwijderd'
  ),
  'intro.booklet.uploaded': defineEvent(
    'intro.booklet.uploaded',
    'audit',
    'intro',
    'info',
    'success',
    'beheer_intro_booklet_uploaded',
    'Intro-informatieboekje geüpload'
  ),
  'intro.booklet.removed': defineEvent(
    'intro.booklet.removed',
    'audit',
    'intro',
    'warning',
    'success',
    'beheer_intro_booklet_removed',
    'Intro-informatieboekje verwijderd'
  ),
  'intro.settings.toggled': defineEvent(
    'intro.settings.toggled',
    'audit',
    'intro',
    'info',
    'success',
    'beheer_intro_settings_toggled',
    'Intro-instelling gewijzigd'
  ),
  'intro.signup.updated': defineEvent(
    'intro.signup.updated',
    'audit',
    'intro',
    'info',
    'success',
    'beheer_intro_signup_updated',
    'Intro-inschrijving bijgewerkt'
  ),
  'intro.signup.deleted': defineEvent(
    'intro.signup.deleted',
    'audit',
    'intro',
    'warning',
    'success',
    'beheer_intro_signup_deleted',
    'Intro-inschrijving verwijderd'
  ),
  'intro.parent_signup.updated': defineEvent(
    'intro.parent_signup.updated',
    'audit',
    'intro',
    'info',
    'success',
    'beheer_intro_parent_signup_updated',
    'Intro-ouderinschrijving bijgewerkt'
  ),
  'intro.parent_signup.deleted': defineEvent(
    'intro.parent_signup.deleted',
    'audit',
    'intro',
    'warning',
    'success',
    'beheer_intro_parent_signup_deleted',
    'Intro-ouderinschrijving verwijderd'
  ),
  'kroegentocht.event.saved': defineEvent(
    'kroegentocht.event.saved',
    'audit',
    'kroegentocht',
    'info',
    'success',
    'beheer_kroegentocht_event_saved',
    'Kroegentocht-evenement opgeslagen'
  ),
  'kroegentocht.event.image_uploaded': defineEvent(
    'kroegentocht.event.image_uploaded',
    'audit',
    'kroegentocht',
    'info',
    'success',
    'beheer_kroegentocht_event_image_uploaded',
    'Kroegentocht-afbeelding geüpload'
  ),
  'kroegentocht.event.groups_updated': defineEvent(
    'kroegentocht.event.groups_updated',
    'audit',
    'kroegentocht',
    'info',
    'success',
    'beheer_kroegentocht_event_groups_updated',
    'Kroegentocht-groepen bijgewerkt'
  ),
  'kroegentocht.signup.created': defineEvent(
    'kroegentocht.signup.created',
    'audit',
    'kroegentocht',
    'info',
    'success',
    'beheer_kroegentocht_signup_created',
    'Handmatige kroegentocht-inschrijving aangemaakt'
  ),
  'kroegentocht.signup.updated': defineEvent(
    'kroegentocht.signup.updated',
    'audit',
    'kroegentocht',
    'info',
    'success',
    'beheer_kroegentocht_signup_updated',
    'Kroegentocht-inschrijving bijgewerkt'
  ),
  'kroegentocht.signup.deleted': defineEvent(
    'kroegentocht.signup.deleted',
    'audit',
    'kroegentocht',
    'warning',
    'success',
    'beheer_kroegentocht_signup_deleted',
    'Kroegentocht-inschrijving verwijderd'
  ),
  'kroegentocht.signup.distributed': defineEvent(
    'kroegentocht.signup.distributed',
    'audit',
    'kroegentocht',
    'info',
    'success',
    'beheer_kroegentocht_signup_distributed',
    'Kroegentocht-deelnemers verdeeld over groepen'
  ),
  'kroegentocht.signup.groups_assigned': defineEvent(
    'kroegentocht.signup.groups_assigned',
    'audit',
    'kroegentocht',
    'info',
    'success',
    'beheer_kroegentocht_signup_groups_assigned',
    'Groepsindeling van kroegentocht opgeslagen'
  ),
  'kroegentocht.ticket.checked_in': defineEvent(
    'kroegentocht.ticket.checked_in',
    'audit',
    'kroegentocht',
    'info',
    'success',
    'beheer_kroegentocht_ticket_checked_in',
    'Check-in van kroegentocht-ticket gewijzigd'
  ),
  'kroegentocht.ticket.updated': defineEvent(
    'kroegentocht.ticket.updated',
    'audit',
    'kroegentocht',
    'info',
    'success',
    'beheer_kroegentocht_ticket_updated',
    'Kroegentocht-tickets bijgewerkt'
  ),
  'kroegentocht.ticket.deleted': defineEvent(
    'kroegentocht.ticket.deleted',
    'audit',
    'kroegentocht',
    'warning',
    'success',
    'beheer_kroegentocht_ticket_deleted',
    'Kroegentocht-ticket verwijderd'
  ),
  'kroegentocht.ticket.email_resent': defineEvent(
    'kroegentocht.ticket.email_resent',
    'audit',
    'kroegentocht',
    'info',
    'success',
    'beheer_kroegentocht_ticket_email_resent',
    'Kroegentocht-tickete-mail opnieuw verzonden'
  ),
  'kroegentocht.sheet.synced': defineEvent(
    'kroegentocht.sheet.synced',
    'audit',
    'kroegentocht',
    'info',
    'success',
    'beheer_kroegentocht_sheet_synced',
    'Kroegentocht Google Sheet gesynchroniseerd'
  ),
  'kroegentocht.scanner.toggled': defineEvent(
    'kroegentocht.scanner.toggled',
    'audit',
    'kroegentocht',
    'info',
    'success',
    'beheer_kroegentocht_scanner_toggled',
    'Kroegentocht-scanner gewijzigd'
  ),
  'activiteiten.export.downloaded': defineEvent(
    'activiteiten.export.downloaded',
    'audit',
    'activiteiten',
    'info',
    'success',
    'beheer_activiteiten_export_downloaded',
    'Activiteit-aanmeldingen geëxporteerd (CSV)'
  ),
  'reis.export.downloaded': defineEvent(
    'reis.export.downloaded',
    'audit',
    'reis',
    'info',
    'success',
    'beheer_reis_export_downloaded',
    'Reisgegevens geëxporteerd (CSV)'
  ),
  'intro.export.downloaded': defineEvent(
    'intro.export.downloaded',
    'audit',
    'intro',
    'info',
    'success',
    'beheer_intro_export_downloaded',
    'Introductiegegevens geëxporteerd (CSV)'
  ),
  'kroegentocht.export.downloaded': defineEvent(
    'kroegentocht.export.downloaded',
    'audit',
    'kroegentocht',
    'info',
    'success',
    'beheer_kroegentocht_export_downloaded',
    'Kroegentocht-groepsindeling geëxporteerd (CSV)'
  ),
  'leden.export.downloaded': defineEvent(
    'leden.export.downloaded',
    'audit',
    'leden',
    'info',
    'success',
    'beheer_leden_export_downloaded',
    'Ledenoverzicht geëxporteerd (CSV)'
  ),
} as const satisfies Record<string, EventDefinition>;

export type EventAction = keyof typeof EVENT_REGISTRY;

export const EVENT_ACTIONS = Object.keys(EVENT_REGISTRY) as EventAction[];

const EVENT_REGISTRY_MAP = new Map<string, EventDefinition>(Object.entries(EVENT_REGISTRY));

export function getEventDefinition(action: string): EventDefinition | undefined {
  return EVENT_REGISTRY_MAP.get(action);
}

export function normalizeLegacyStatus(
  status: string,
  severity?: LogSeverity
): NormalizedStatusResult {
  const normalized = status.trim().toUpperCase();

  if (
    normalized === 'ERROR' ||
    normalized === 'FAILED' ||
    normalized === 'FAILURE' ||
    normalized === 'CRITICAL'
  ) {
    return { status: 'FAILED', outcome: 'failure' };
  }

  if (severity === 'error' || severity === 'critical') {
    return { status: 'FAILED', outcome: 'failure' };
  }

  if (normalized === 'WARNING' || normalized === 'WARN') {
    return { status: 'WARNING', outcome: 'success' };
  }

  if (normalized === 'INFO' || normalized === 'DEBUG') {
    return { status: 'INFO', outcome: 'success' };
  }

  if (normalized === 'SUCCESS' || normalized === 'OK') {
    const resolvedStatus: LegacyLogStatus =
      severity === 'warning' ? 'WARNING' : 'SUCCESS';
    return { status: resolvedStatus, outcome: 'success' };
  }

  if (severity === 'warning') {
    return { status: 'WARNING', outcome: 'success' };
  }

  if (severity === 'debug') {
    return { status: 'INFO', outcome: 'success' };
  }

  return { status: 'SUCCESS', outcome: 'success' };
}
