import { relations } from "drizzle-orm/relations";
import { intro_group_members, intro_group_attendance, directus_users, borrelbar_claims, intro_group_member_notes, cobo, cobo_board_preferences, vacancy_submissions, directus_files, vacancies, cobo_guest_boards, intro_group_attendance_log, nda_templates, nda_signatures, committees, nda_settings, clubs, club_members, Stickers, Board, Board_Members, contacts, directus_roles, directus_access, directus_policies, directus_comments, directus_dashboards, directus_folders, directus_collections, directus_flows, directus_panels, directus_permissions, directus_presets, directus_activity, directus_revisions, directus_versions, directus_shares, directus_notifications, vacancy_verification_tokens, directus_operations, intro_blogs, vacancy_ict_directions, vacancies_vacancy_ict_directions, documents, events, event_signups, events_directus_users, intro_blog_likes, events_members, hero_banners, intro_blog_gallery, pub_crawl_events, membership_history, pub_crawl_signups, pub_crawl_signups_transactions, transactions, push_notification, vacancy_submission_direction_links, intro_planning, pub_crawl_tickets, intro_parent_signups, trips, vacancy_direction_links, trip_signups, trip_groups, trip_activities, trip_signup_activities, safe_havens, sponsors, intro_confidants, intro_gallery, directus_sessions, roles, role_permissions, permissions, webshop_preorders, auth_accounts, borrelbar_settings, auth_sessions, committee_members, intro_planning_signups, intro_signups, webshop_products, webshop_product_variants, intro_settings, directus_deployments, webshop_product_media, directus_deployment_projects, directus_settings, directus_deployment_runs, webshop_drop_windows, webshop_preorder_lines, intro_groups, intro_group_leaders, pizza_rounds, pizza_orders } from "./schema";

export const intro_group_attendanceRelations = relations(intro_group_attendance, ({one}) => ({
	intro_group_member: one(intro_group_members, {
		fields: [intro_group_attendance.intro_group_member_id],
		references: [intro_group_members.id]
	}),
	directus_user: one(directus_users, {
		fields: [intro_group_attendance.status_by],
		references: [directus_users.id]
	}),
}));

export const intro_group_membersRelations = relations(intro_group_members, ({one, many}) => ({
	intro_group_attendances: many(intro_group_attendance),
	intro_group_member_notes: many(intro_group_member_notes),
	intro_group_attendance_logs: many(intro_group_attendance_log),
	intro_group: one(intro_groups, {
		fields: [intro_group_members.intro_group_id],
		references: [intro_groups.id]
	}),
	directus_user: one(directus_users, {
		fields: [intro_group_members.added_by],
		references: [directus_users.id]
	}),
}));

export const directus_usersRelations = relations(directus_users, ({one, many}) => ({
	intro_group_attendances: many(intro_group_attendance),
	borrelbar_claims_user_id: many(borrelbar_claims, {
		relationName: "borrelbar_claims_user_id_directus_users_id"
	}),
	borrelbar_claims_user_updated: many(borrelbar_claims, {
		relationName: "borrelbar_claims_user_updated_directus_users_id"
	}),
	intro_group_member_notes: many(intro_group_member_notes),
	cobo_board_preferences: many(cobo_board_preferences),
	vacancy_submissions: many(vacancy_submissions),
	vacancies: many(vacancies),
	intro_group_attendance_logs: many(intro_group_attendance_log),
	nda_signatures: many(nda_signatures),
	nda_settings: many(nda_settings),
	nda_templates_secretary_user_id: many(nda_templates, {
		relationName: "nda_templates_secretary_user_id_directus_users_id"
	}),
	nda_templates_user_created: many(nda_templates, {
		relationName: "nda_templates_user_created_directus_users_id"
	}),
	Stickers_user_created: many(Stickers, {
		relationName: "Stickers_user_created_directus_users_id"
	}),
	Stickers_user_updated: many(Stickers, {
		relationName: "Stickers_user_updated_directus_users_id"
	}),
	Boards_user_created: many(Board, {
		relationName: "Board_user_created_directus_users_id"
	}),
	Boards_user_updated: many(Board, {
		relationName: "Board_user_updated_directus_users_id"
	}),
	Board_Members: many(Board_Members),
	directus_accesses: many(directus_access),
	directus_comments_user_created: many(directus_comments, {
		relationName: "directus_comments_user_created_directus_users_id"
	}),
	directus_comments_user_updated: many(directus_comments, {
		relationName: "directus_comments_user_updated_directus_users_id"
	}),
	directus_dashboards: many(directus_dashboards),
	directus_files_uploaded_by: many(directus_files, {
		relationName: "directus_files_uploaded_by_directus_users_id"
	}),
	directus_files_modified_by: many(directus_files, {
		relationName: "directus_files_modified_by_directus_users_id"
	}),
	directus_flows: many(directus_flows),
	directus_panels: many(directus_panels),
	directus_presets: many(directus_presets),
	directus_shares: many(directus_shares),
	directus_notifications_recipient: many(directus_notifications, {
		relationName: "directus_notifications_recipient_directus_users_id"
	}),
	directus_notifications_sender: many(directus_notifications, {
		relationName: "directus_notifications_sender_directus_users_id"
	}),
	directus_operations: many(directus_operations),
	directus_versions_user_created: many(directus_versions, {
		relationName: "directus_versions_user_created_directus_users_id"
	}),
	directus_versions_user_updated: many(directus_versions, {
		relationName: "directus_versions_user_updated_directus_users_id"
	}),
	intro_blogs_user_created: many(intro_blogs, {
		relationName: "intro_blogs_user_created_directus_users_id"
	}),
	intro_blogs_user_updated: many(intro_blogs, {
		relationName: "intro_blogs_user_updated_directus_users_id"
	}),
	event_signups: many(event_signups),
	events_directus_users: many(events_directus_users),
	intro_blog_likes: many(intro_blog_likes),
	hero_banners: many(hero_banners),
	membership_histories: many(membership_history),
	push_notifications: many(push_notification),
	pub_crawl_signups: many(pub_crawl_signups),
	intro_plannings_user_created: many(intro_planning, {
		relationName: "intro_planning_user_created_directus_users_id"
	}),
	intro_plannings_user_updated: many(intro_planning, {
		relationName: "intro_planning_user_updated_directus_users_id"
	}),
	intro_parent_signups_user_created: many(intro_parent_signups, {
		relationName: "intro_parent_signups_user_created_directus_users_id"
	}),
	intro_parent_signups_user_updated: many(intro_parent_signups, {
		relationName: "intro_parent_signups_user_updated_directus_users_id"
	}),
	intro_parent_signups_user_id: many(intro_parent_signups, {
		relationName: "intro_parent_signups_user_id_directus_users_id"
	}),
	intro_parent_signups_approved_by: many(intro_parent_signups, {
		relationName: "intro_parent_signups_approved_by_directus_users_id"
	}),
	trip_signups: many(trip_signups),
	safe_havens: many(safe_havens),
	directus_sessions: many(directus_sessions),
	transactions_user_id: many(transactions, {
		relationName: "transactions_user_id_directus_users_id"
	}),
	transactions_approved_by: many(transactions, {
		relationName: "transactions_approved_by_directus_users_id"
	}),
	auth_accounts: many(auth_accounts),
	borrelbar_settings: many(borrelbar_settings),
	auth_sessions: many(auth_sessions),
	committee_members: many(committee_members),
	intro_planning_signups: many(intro_planning_signups),
	directus_role: one(directus_roles, {
		fields: [directus_users.role],
		references: [directus_roles.id]
	}),
	directus_deployments: many(directus_deployments),
	directus_deployment_projects: many(directus_deployment_projects),
	directus_deployment_runs: many(directus_deployment_runs),
	webshop_preorders: many(webshop_preorders),
	intro_groups: many(intro_groups),
	intro_group_leaders: many(intro_group_leaders),
	intro_group_members: many(intro_group_members),
}));

export const borrelbar_claimsRelations = relations(borrelbar_claims, ({one}) => ({
	directus_user_user_id: one(directus_users, {
		fields: [borrelbar_claims.user_id],
		references: [directus_users.id],
		relationName: "borrelbar_claims_user_id_directus_users_id"
	}),
	directus_user_user_updated: one(directus_users, {
		fields: [borrelbar_claims.user_updated],
		references: [directus_users.id],
		relationName: "borrelbar_claims_user_updated_directus_users_id"
	}),
}));

export const intro_group_member_notesRelations = relations(intro_group_member_notes, ({one}) => ({
	intro_group_member: one(intro_group_members, {
		fields: [intro_group_member_notes.intro_group_member_id],
		references: [intro_group_members.id]
	}),
	directus_user: one(directus_users, {
		fields: [intro_group_member_notes.created_by],
		references: [directus_users.id]
	}),
}));

export const cobo_board_preferencesRelations = relations(cobo_board_preferences, ({one}) => ({
	cobo: one(cobo, {
		fields: [cobo_board_preferences.cobo_id],
		references: [cobo.id]
	}),
	directus_user: one(directus_users, {
		fields: [cobo_board_preferences.user_id],
		references: [directus_users.id]
	}),
}));

export const coboRelations = relations(cobo, ({many}) => ({
	cobo_board_preferences: many(cobo_board_preferences),
	cobo_guest_boards: many(cobo_guest_boards),
}));

export const vacancy_submissionsRelations = relations(vacancy_submissions, ({one, many}) => ({
	directus_user: one(directus_users, {
		fields: [vacancy_submissions.reviewed_by],
		references: [directus_users.id]
	}),
	directus_file_image: one(directus_files, {
		fields: [vacancy_submissions.image],
		references: [directus_files.id],
		relationName: "vacancy_submissions_image_directus_files_id"
	}),
	directus_file_document: one(directus_files, {
		fields: [vacancy_submissions.document],
		references: [directus_files.id],
		relationName: "vacancy_submissions_document_directus_files_id"
	}),
	vacancy: one(vacancies, {
		fields: [vacancy_submissions.approved_vacancy_id],
		references: [vacancies.id]
	}),
	vacancy_verification_tokens: many(vacancy_verification_tokens),
	vacancy_submission_direction_links: many(vacancy_submission_direction_links),
}));

export const directus_filesRelations = relations(directus_files, ({one, many}) => ({
	vacancy_submissions_image: many(vacancy_submissions, {
		relationName: "vacancy_submissions_image_directus_files_id"
	}),
	vacancy_submissions_document: many(vacancy_submissions, {
		relationName: "vacancy_submissions_document_directus_files_id"
	}),
	vacancies_image: many(vacancies, {
		relationName: "vacancies_image_directus_files_id"
	}),
	vacancies_document: many(vacancies, {
		relationName: "vacancies_document_directus_files_id"
	}),
	nda_signatures_member_signature: many(nda_signatures, {
		relationName: "nda_signatures_member_signature_directus_files_id"
	}),
	nda_signatures_signed_document: many(nda_signatures, {
		relationName: "nda_signatures_signed_document_directus_files_id"
	}),
	nda_templates: many(nda_templates),
	Stickers: many(Stickers),
	Boards: many(Board),
	contacts: many(contacts),
	committees: many(committees),
	directus_folder: one(directus_folders, {
		fields: [directus_files.folder],
		references: [directus_folders.id]
	}),
	directus_user_uploaded_by: one(directus_users, {
		fields: [directus_files.uploaded_by],
		references: [directus_users.id],
		relationName: "directus_files_uploaded_by_directus_users_id"
	}),
	directus_user_modified_by: one(directus_users, {
		fields: [directus_files.modified_by],
		references: [directus_users.id],
		relationName: "directus_files_modified_by_directus_users_id"
	}),
	intro_blogs: many(intro_blogs),
	documents: many(documents),
	events: many(events),
	hero_banners: many(hero_banners),
	intro_blog_galleries: many(intro_blog_gallery),
	pub_crawl_events: many(pub_crawl_events),
	trips: many(trips),
	trip_activities: many(trip_activities),
	safe_havens: many(safe_havens),
	sponsors: many(sponsors),
	intro_confidants: many(intro_confidants),
	intro_galleries: many(intro_gallery),
	clubs: many(clubs),
	intro_settings_info_booklet: many(intro_settings, {
		relationName: "intro_settings_info_booklet_directus_files_id"
	}),
	intro_settings_planning_image: many(intro_settings, {
		relationName: "intro_settings_planning_image_directus_files_id"
	}),
	webshop_product_medias: many(webshop_product_media),
	directus_settings_project_logo: many(directus_settings, {
		relationName: "directus_settings_project_logo_directus_files_id"
	}),
	directus_settings_public_foreground: many(directus_settings, {
		relationName: "directus_settings_public_foreground_directus_files_id"
	}),
	directus_settings_public_background: many(directus_settings, {
		relationName: "directus_settings_public_background_directus_files_id"
	}),
	directus_settings_public_favicon: many(directus_settings, {
		relationName: "directus_settings_public_favicon_directus_files_id"
	}),
}));

export const vacanciesRelations = relations(vacancies, ({one, many}) => ({
	vacancy_submissions: many(vacancy_submissions),
	directus_user: one(directus_users, {
		fields: [vacancies.created_by],
		references: [directus_users.id]
	}),
	directus_file_image: one(directus_files, {
		fields: [vacancies.image],
		references: [directus_files.id],
		relationName: "vacancies_image_directus_files_id"
	}),
	directus_file_document: one(directus_files, {
		fields: [vacancies.document],
		references: [directus_files.id],
		relationName: "vacancies_document_directus_files_id"
	}),
	vacancies_vacancy_ict_directions: many(vacancies_vacancy_ict_directions),
	vacancy_direction_links: many(vacancy_direction_links),
}));

export const cobo_guest_boardsRelations = relations(cobo_guest_boards, ({one}) => ({
	cobo: one(cobo, {
		fields: [cobo_guest_boards.cobo_id],
		references: [cobo.id]
	}),
}));

export const intro_group_attendance_logRelations = relations(intro_group_attendance_log, ({one}) => ({
	intro_group_member: one(intro_group_members, {
		fields: [intro_group_attendance_log.intro_group_member_id],
		references: [intro_group_members.id]
	}),
	directus_user: one(directus_users, {
		fields: [intro_group_attendance_log.changed_by],
		references: [directus_users.id]
	}),
}));

export const nda_signaturesRelations = relations(nda_signatures, ({one}) => ({
	nda_template: one(nda_templates, {
		fields: [nda_signatures.nda_template_id],
		references: [nda_templates.id]
	}),
	committee: one(committees, {
		fields: [nda_signatures.committee_id],
		references: [committees.id]
	}),
	directus_user: one(directus_users, {
		fields: [nda_signatures.user_id],
		references: [directus_users.id]
	}),
	directus_file_member_signature: one(directus_files, {
		fields: [nda_signatures.member_signature],
		references: [directus_files.id],
		relationName: "nda_signatures_member_signature_directus_files_id"
	}),
	directus_file_signed_document: one(directus_files, {
		fields: [nda_signatures.signed_document],
		references: [directus_files.id],
		relationName: "nda_signatures_signed_document_directus_files_id"
	}),
}));

export const nda_templatesRelations = relations(nda_templates, ({one, many}) => ({
	nda_signatures: many(nda_signatures),
	committee: one(committees, {
		fields: [nda_templates.committee_id],
		references: [committees.id]
	}),
	directus_file: one(directus_files, {
		fields: [nda_templates.document],
		references: [directus_files.id]
	}),
	directus_user_secretary_user_id: one(directus_users, {
		fields: [nda_templates.secretary_user_id],
		references: [directus_users.id],
		relationName: "nda_templates_secretary_user_id_directus_users_id"
	}),
	directus_user_user_created: one(directus_users, {
		fields: [nda_templates.user_created],
		references: [directus_users.id],
		relationName: "nda_templates_user_created_directus_users_id"
	}),
}));

export const committeesRelations = relations(committees, ({one, many}) => ({
	nda_signatures: many(nda_signatures),
	nda_templates: many(nda_templates),
	directus_file: one(directus_files, {
		fields: [committees.image],
		references: [directus_files.id]
	}),
	events: many(events),
	committee_members: many(committee_members),
}));

export const nda_settingsRelations = relations(nda_settings, ({one}) => ({
	directus_user: one(directus_users, {
		fields: [nda_settings.secretary_user_id],
		references: [directus_users.id]
	}),
}));

export const club_membersRelations = relations(club_members, ({one}) => ({
	club: one(clubs, {
		fields: [club_members.club_id],
		references: [clubs.id]
	}),
}));

export const clubsRelations = relations(clubs, ({one, many}) => ({
	club_members: many(club_members),
	directus_file: one(directus_files, {
		fields: [clubs.image],
		references: [directus_files.id]
	}),
}));

export const StickersRelations = relations(Stickers, ({one}) => ({
	directus_user_user_created: one(directus_users, {
		fields: [Stickers.user_created],
		references: [directus_users.id],
		relationName: "Stickers_user_created_directus_users_id"
	}),
	directus_user_user_updated: one(directus_users, {
		fields: [Stickers.user_updated],
		references: [directus_users.id],
		relationName: "Stickers_user_updated_directus_users_id"
	}),
	directus_file: one(directus_files, {
		fields: [Stickers.image],
		references: [directus_files.id]
	}),
}));

export const BoardRelations = relations(Board, ({one, many}) => ({
	directus_user_user_created: one(directus_users, {
		fields: [Board.user_created],
		references: [directus_users.id],
		relationName: "Board_user_created_directus_users_id"
	}),
	directus_user_user_updated: one(directus_users, {
		fields: [Board.user_updated],
		references: [directus_users.id],
		relationName: "Board_user_updated_directus_users_id"
	}),
	directus_file: one(directus_files, {
		fields: [Board.image],
		references: [directus_files.id]
	}),
	Board_Members: many(Board_Members),
}));

export const Board_MembersRelations = relations(Board_Members, ({one}) => ({
	Board: one(Board, {
		fields: [Board_Members.board_id],
		references: [Board.id]
	}),
	directus_user: one(directus_users, {
		fields: [Board_Members.user_id],
		references: [directus_users.id]
	}),
}));

export const contactsRelations = relations(contacts, ({one}) => ({
	directus_file: one(directus_files, {
		fields: [contacts.image],
		references: [directus_files.id]
	}),
}));

export const directus_accessRelations = relations(directus_access, ({one}) => ({
	directus_role: one(directus_roles, {
		fields: [directus_access.role],
		references: [directus_roles.id]
	}),
	directus_user: one(directus_users, {
		fields: [directus_access.user],
		references: [directus_users.id]
	}),
	directus_policy: one(directus_policies, {
		fields: [directus_access.policy],
		references: [directus_policies.id]
	}),
}));

export const directus_rolesRelations = relations(directus_roles, ({one, many}) => ({
	directus_accesses: many(directus_access),
	directus_presets: many(directus_presets),
	directus_role: one(directus_roles, {
		fields: [directus_roles.parent],
		references: [directus_roles.id],
		relationName: "directus_roles_parent_directus_roles_id"
	}),
	directus_roles: many(directus_roles, {
		relationName: "directus_roles_parent_directus_roles_id"
	}),
	directus_shares: many(directus_shares),
	directus_users: many(directus_users),
	directus_settings: many(directus_settings),
}));

export const directus_policiesRelations = relations(directus_policies, ({many}) => ({
	directus_accesses: many(directus_access),
	directus_permissions: many(directus_permissions),
}));

export const directus_commentsRelations = relations(directus_comments, ({one}) => ({
	directus_user_user_created: one(directus_users, {
		fields: [directus_comments.user_created],
		references: [directus_users.id],
		relationName: "directus_comments_user_created_directus_users_id"
	}),
	directus_user_user_updated: one(directus_users, {
		fields: [directus_comments.user_updated],
		references: [directus_users.id],
		relationName: "directus_comments_user_updated_directus_users_id"
	}),
}));

export const directus_dashboardsRelations = relations(directus_dashboards, ({one, many}) => ({
	directus_user: one(directus_users, {
		fields: [directus_dashboards.user_created],
		references: [directus_users.id]
	}),
	directus_panels: many(directus_panels),
}));

export const directus_foldersRelations = relations(directus_folders, ({one, many}) => ({
	directus_folder: one(directus_folders, {
		fields: [directus_folders.parent],
		references: [directus_folders.id],
		relationName: "directus_folders_parent_directus_folders_id"
	}),
	directus_folders: many(directus_folders, {
		relationName: "directus_folders_parent_directus_folders_id"
	}),
	directus_files: many(directus_files),
	directus_settings: many(directus_settings),
}));

export const directus_collectionsRelations = relations(directus_collections, ({one, many}) => ({
	directus_collection: one(directus_collections, {
		fields: [directus_collections.group],
		references: [directus_collections.collection],
		relationName: "directus_collections_group_directus_collections_collection"
	}),
	directus_collections: many(directus_collections, {
		relationName: "directus_collections_group_directus_collections_collection"
	}),
	directus_shares: many(directus_shares),
	directus_versions: many(directus_versions),
}));

export const directus_flowsRelations = relations(directus_flows, ({one, many}) => ({
	directus_user: one(directus_users, {
		fields: [directus_flows.user_created],
		references: [directus_users.id]
	}),
	directus_operations: many(directus_operations),
}));

export const directus_panelsRelations = relations(directus_panels, ({one}) => ({
	directus_dashboard: one(directus_dashboards, {
		fields: [directus_panels.dashboard],
		references: [directus_dashboards.id]
	}),
	directus_user: one(directus_users, {
		fields: [directus_panels.user_created],
		references: [directus_users.id]
	}),
}));

export const directus_permissionsRelations = relations(directus_permissions, ({one}) => ({
	directus_policy: one(directus_policies, {
		fields: [directus_permissions.policy],
		references: [directus_policies.id]
	}),
}));

export const directus_presetsRelations = relations(directus_presets, ({one}) => ({
	directus_user: one(directus_users, {
		fields: [directus_presets.user],
		references: [directus_users.id]
	}),
	directus_role: one(directus_roles, {
		fields: [directus_presets.role],
		references: [directus_roles.id]
	}),
}));

export const directus_revisionsRelations = relations(directus_revisions, ({one, many}) => ({
	directus_activity: one(directus_activity, {
		fields: [directus_revisions.activity],
		references: [directus_activity.id]
	}),
	directus_version: one(directus_versions, {
		fields: [directus_revisions.version],
		references: [directus_versions.id]
	}),
	directus_revision: one(directus_revisions, {
		fields: [directus_revisions.parent],
		references: [directus_revisions.id],
		relationName: "directus_revisions_parent_directus_revisions_id"
	}),
	directus_revisions: many(directus_revisions, {
		relationName: "directus_revisions_parent_directus_revisions_id"
	}),
}));

export const directus_activityRelations = relations(directus_activity, ({many}) => ({
	directus_revisions: many(directus_revisions),
}));

export const directus_versionsRelations = relations(directus_versions, ({one, many}) => ({
	directus_revisions: many(directus_revisions),
	directus_collection: one(directus_collections, {
		fields: [directus_versions.collection],
		references: [directus_collections.collection]
	}),
	directus_user_user_created: one(directus_users, {
		fields: [directus_versions.user_created],
		references: [directus_users.id],
		relationName: "directus_versions_user_created_directus_users_id"
	}),
	directus_user_user_updated: one(directus_users, {
		fields: [directus_versions.user_updated],
		references: [directus_users.id],
		relationName: "directus_versions_user_updated_directus_users_id"
	}),
}));

export const directus_sharesRelations = relations(directus_shares, ({one, many}) => ({
	directus_collection: one(directus_collections, {
		fields: [directus_shares.collection],
		references: [directus_collections.collection]
	}),
	directus_role: one(directus_roles, {
		fields: [directus_shares.role],
		references: [directus_roles.id]
	}),
	directus_user: one(directus_users, {
		fields: [directus_shares.user_created],
		references: [directus_users.id]
	}),
	directus_sessions: many(directus_sessions),
}));

export const directus_notificationsRelations = relations(directus_notifications, ({one}) => ({
	directus_user_recipient: one(directus_users, {
		fields: [directus_notifications.recipient],
		references: [directus_users.id],
		relationName: "directus_notifications_recipient_directus_users_id"
	}),
	directus_user_sender: one(directus_users, {
		fields: [directus_notifications.sender],
		references: [directus_users.id],
		relationName: "directus_notifications_sender_directus_users_id"
	}),
}));

export const vacancy_verification_tokensRelations = relations(vacancy_verification_tokens, ({one}) => ({
	vacancy_submission: one(vacancy_submissions, {
		fields: [vacancy_verification_tokens.submission_id],
		references: [vacancy_submissions.id]
	}),
}));

export const directus_operationsRelations = relations(directus_operations, ({one, many}) => ({
	directus_flow: one(directus_flows, {
		fields: [directus_operations.flow],
		references: [directus_flows.id]
	}),
	directus_user: one(directus_users, {
		fields: [directus_operations.user_created],
		references: [directus_users.id]
	}),
	directus_operation_reject: one(directus_operations, {
		fields: [directus_operations.reject],
		references: [directus_operations.id],
		relationName: "directus_operations_reject_directus_operations_id"
	}),
	directus_operations_reject: many(directus_operations, {
		relationName: "directus_operations_reject_directus_operations_id"
	}),
	directus_operation_resolve: one(directus_operations, {
		fields: [directus_operations.resolve],
		references: [directus_operations.id],
		relationName: "directus_operations_resolve_directus_operations_id"
	}),
	directus_operations_resolve: many(directus_operations, {
		relationName: "directus_operations_resolve_directus_operations_id"
	}),
}));

export const intro_blogsRelations = relations(intro_blogs, ({one, many}) => ({
	directus_user_user_created: one(directus_users, {
		fields: [intro_blogs.user_created],
		references: [directus_users.id],
		relationName: "intro_blogs_user_created_directus_users_id"
	}),
	directus_user_user_updated: one(directus_users, {
		fields: [intro_blogs.user_updated],
		references: [directus_users.id],
		relationName: "intro_blogs_user_updated_directus_users_id"
	}),
	directus_file: one(directus_files, {
		fields: [intro_blogs.image],
		references: [directus_files.id]
	}),
	intro_blog_likes: many(intro_blog_likes),
	intro_blog_galleries: many(intro_blog_gallery),
}));

export const vacancies_vacancy_ict_directionsRelations = relations(vacancies_vacancy_ict_directions, ({one}) => ({
	vacancy_ict_direction: one(vacancy_ict_directions, {
		fields: [vacancies_vacancy_ict_directions.vacancy_ict_directions_id],
		references: [vacancy_ict_directions.id]
	}),
	vacancy: one(vacancies, {
		fields: [vacancies_vacancy_ict_directions.vacancies_id],
		references: [vacancies.id]
	}),
}));

export const vacancy_ict_directionsRelations = relations(vacancy_ict_directions, ({many}) => ({
	vacancies_vacancy_ict_directions: many(vacancies_vacancy_ict_directions),
	vacancy_submission_direction_links: many(vacancy_submission_direction_links),
	vacancy_direction_links: many(vacancy_direction_links),
}));

export const documentsRelations = relations(documents, ({one}) => ({
	directus_file: one(directus_files, {
		fields: [documents.file],
		references: [directus_files.id]
	}),
}));

export const event_signupsRelations = relations(event_signups, ({one, many}) => ({
	event: one(events, {
		fields: [event_signups.event_id],
		references: [events.id]
	}),
	directus_user: one(directus_users, {
		fields: [event_signups.directus_relations],
		references: [directus_users.id]
	}),
	transactions: many(transactions),
}));

export const eventsRelations = relations(events, ({one, many}) => ({
	event_signups: many(event_signups),
	events_directus_users: many(events_directus_users),
	committee: one(committees, {
		fields: [events.committee_id],
		references: [committees.id]
	}),
	directus_file: one(directus_files, {
		fields: [events.image],
		references: [directus_files.id]
	}),
	events_members: many(events_members),
}));

export const events_directus_usersRelations = relations(events_directus_users, ({one}) => ({
	event: one(events, {
		fields: [events_directus_users.events_id],
		references: [events.id]
	}),
	directus_user: one(directus_users, {
		fields: [events_directus_users.directus_users_id],
		references: [directus_users.id]
	}),
}));

export const intro_blog_likesRelations = relations(intro_blog_likes, ({one}) => ({
	intro_blog: one(intro_blogs, {
		fields: [intro_blog_likes.blog],
		references: [intro_blogs.id]
	}),
	directus_user: one(directus_users, {
		fields: [intro_blog_likes.user_id],
		references: [directus_users.id]
	}),
}));

export const events_membersRelations = relations(events_members, ({one}) => ({
	event: one(events, {
		fields: [events_members.events_id],
		references: [events.id]
	}),
}));

export const hero_bannersRelations = relations(hero_banners, ({one}) => ({
	directus_file: one(directus_files, {
		fields: [hero_banners.image],
		references: [directus_files.id]
	}),
}));

export const intro_blog_galleryRelations = relations(intro_blog_gallery, ({one}) => ({
	intro_blog: one(intro_blogs, {
		fields: [intro_blog_gallery.intro_blog_id],
		references: [intro_blogs.id]
	}),
	directus_file: one(directus_files, {
		fields: [intro_blog_gallery.directus_files_id],
		references: [directus_files.id]
	}),
}));

export const pub_crawl_eventsRelations = relations(pub_crawl_events, ({one, many}) => ({
	directus_file: one(directus_files, {
		fields: [pub_crawl_events.image],
		references: [directus_files.id]
	}),
	pub_crawl_signups: many(pub_crawl_signups),
}));

export const membership_historyRelations = relations(membership_history, ({one}) => ({
	directus_user: one(directus_users, {
		fields: [membership_history.user_id],
		references: [directus_users.id]
	}),
}));

export const pub_crawl_signups_transactionsRelations = relations(pub_crawl_signups_transactions, ({one}) => ({
	pub_crawl_signup: one(pub_crawl_signups, {
		fields: [pub_crawl_signups_transactions.pub_crawl_signups_id],
		references: [pub_crawl_signups.id]
	}),
	transaction: one(transactions, {
		fields: [pub_crawl_signups_transactions.transactions_id],
		references: [transactions.id]
	}),
}));

export const pub_crawl_signupsRelations = relations(pub_crawl_signups, ({one, many}) => ({
	pub_crawl_signups_transactions: many(pub_crawl_signups_transactions),
	pub_crawl_event: one(pub_crawl_events, {
		fields: [pub_crawl_signups.pub_crawl_event_id],
		references: [pub_crawl_events.id]
	}),
	directus_user: one(directus_users, {
		fields: [pub_crawl_signups.directus_relations],
		references: [directus_users.id]
	}),
	pub_crawl_tickets: many(pub_crawl_tickets),
	transactions: many(transactions),
}));

export const transactionsRelations = relations(transactions, ({one, many}) => ({
	pub_crawl_signups_transactions: many(pub_crawl_signups_transactions),
	directus_user_user_id: one(directus_users, {
		fields: [transactions.user_id],
		references: [directus_users.id],
		relationName: "transactions_user_id_directus_users_id"
	}),
	event_signup: one(event_signups, {
		fields: [transactions.registration],
		references: [event_signups.id]
	}),
	directus_user_approved_by: one(directus_users, {
		fields: [transactions.approved_by],
		references: [directus_users.id],
		relationName: "transactions_approved_by_directus_users_id"
	}),
	pub_crawl_signup: one(pub_crawl_signups, {
		fields: [transactions.pub_crawl_signup],
		references: [pub_crawl_signups.id]
	}),
	trip_signup: one(trip_signups, {
		fields: [transactions.trip_signup],
		references: [trip_signups.id]
	}),
	webshop_preorder: one(webshop_preorders, {
		fields: [transactions.webshop_preorder],
		references: [webshop_preorders.id]
	}),
}));

export const push_notificationRelations = relations(push_notification, ({one}) => ({
	directus_user: one(directus_users, {
		fields: [push_notification.user_id],
		references: [directus_users.id]
	}),
}));

export const vacancy_submission_direction_linksRelations = relations(vacancy_submission_direction_links, ({one}) => ({
	vacancy_ict_direction: one(vacancy_ict_directions, {
		fields: [vacancy_submission_direction_links.vacancy_ict_directions_id],
		references: [vacancy_ict_directions.id]
	}),
	vacancy_submission: one(vacancy_submissions, {
		fields: [vacancy_submission_direction_links.vacancy_submissions_id],
		references: [vacancy_submissions.id]
	}),
}));

export const intro_planningRelations = relations(intro_planning, ({one, many}) => ({
	directus_user_user_created: one(directus_users, {
		fields: [intro_planning.user_created],
		references: [directus_users.id],
		relationName: "intro_planning_user_created_directus_users_id"
	}),
	directus_user_user_updated: one(directus_users, {
		fields: [intro_planning.user_updated],
		references: [directus_users.id],
		relationName: "intro_planning_user_updated_directus_users_id"
	}),
	intro_planning_signups: many(intro_planning_signups),
}));

export const pub_crawl_ticketsRelations = relations(pub_crawl_tickets, ({one}) => ({
	pub_crawl_signup: one(pub_crawl_signups, {
		fields: [pub_crawl_tickets.signup_id],
		references: [pub_crawl_signups.id]
	}),
}));

export const intro_parent_signupsRelations = relations(intro_parent_signups, ({one}) => ({
	directus_user_user_created: one(directus_users, {
		fields: [intro_parent_signups.user_created],
		references: [directus_users.id],
		relationName: "intro_parent_signups_user_created_directus_users_id"
	}),
	directus_user_user_updated: one(directus_users, {
		fields: [intro_parent_signups.user_updated],
		references: [directus_users.id],
		relationName: "intro_parent_signups_user_updated_directus_users_id"
	}),
	directus_user_user_id: one(directus_users, {
		fields: [intro_parent_signups.user_id],
		references: [directus_users.id],
		relationName: "intro_parent_signups_user_id_directus_users_id"
	}),
	directus_user_approved_by: one(directus_users, {
		fields: [intro_parent_signups.approved_by],
		references: [directus_users.id],
		relationName: "intro_parent_signups_approved_by_directus_users_id"
	}),
}));

export const tripsRelations = relations(trips, ({one, many}) => ({
	directus_file: one(directus_files, {
		fields: [trips.image],
		references: [directus_files.id]
	}),
	trip_signups: many(trip_signups),
	trip_groups: many(trip_groups),
	trip_activities: many(trip_activities),
}));

export const vacancy_direction_linksRelations = relations(vacancy_direction_links, ({one}) => ({
	vacancy_ict_direction: one(vacancy_ict_directions, {
		fields: [vacancy_direction_links.vacancy_ict_directions_id],
		references: [vacancy_ict_directions.id]
	}),
	vacancy: one(vacancies, {
		fields: [vacancy_direction_links.vacancies_id],
		references: [vacancies.id]
	}),
}));

export const trip_signupsRelations = relations(trip_signups, ({one, many}) => ({
	trip: one(trips, {
		fields: [trip_signups.trip_id],
		references: [trips.id]
	}),
	directus_user: one(directus_users, {
		fields: [trip_signups.directus_relations],
		references: [directus_users.id]
	}),
	room: one(trip_groups, {
		fields: [trip_signups.room_id],
		references: [trip_groups.id],
		relationName: "trip_signups_room_id_trip_groups_id"
	}),
	bus: one(trip_groups, {
		fields: [trip_signups.bus_id],
		references: [trip_groups.id],
		relationName: "trip_signups_bus_id_trip_groups_id"
	}),
	trip_signup_activities: many(trip_signup_activities),
	transactions: many(transactions),
}));

export const trip_groupsRelations = relations(trip_groups, ({one, many}) => ({
	trip: one(trips, {
		fields: [trip_groups.trip_id],
		references: [trips.id]
	}),
	room_signups: many(trip_signups, {
		relationName: "trip_signups_room_id_trip_groups_id"
	}),
	bus_signups: many(trip_signups, {
		relationName: "trip_signups_bus_id_trip_groups_id"
	}),
}));

export const trip_activitiesRelations = relations(trip_activities, ({one, many}) => ({
	trip: one(trips, {
		fields: [trip_activities.trip_id],
		references: [trips.id]
	}),
	directus_file: one(directus_files, {
		fields: [trip_activities.image],
		references: [directus_files.id]
	}),
	trip_signup_activities: many(trip_signup_activities),
}));

export const trip_signup_activitiesRelations = relations(trip_signup_activities, ({one}) => ({
	trip_signup: one(trip_signups, {
		fields: [trip_signup_activities.trip_signup_id],
		references: [trip_signups.id]
	}),
	trip_activity: one(trip_activities, {
		fields: [trip_signup_activities.trip_activity_id],
		references: [trip_activities.id]
	}),
}));

export const safe_havensRelations = relations(safe_havens, ({one}) => ({
	directus_file: one(directus_files, {
		fields: [safe_havens.image],
		references: [directus_files.id]
	}),
	directus_user: one(directus_users, {
		fields: [safe_havens.user_id],
		references: [directus_users.id]
	}),
}));

export const sponsorsRelations = relations(sponsors, ({one}) => ({
	directus_file: one(directus_files, {
		fields: [sponsors.image],
		references: [directus_files.id]
	}),
}));

export const intro_confidantsRelations = relations(intro_confidants, ({one}) => ({
	directus_file: one(directus_files, {
		fields: [intro_confidants.image],
		references: [directus_files.id]
	}),
}));

export const intro_galleryRelations = relations(intro_gallery, ({one}) => ({
	directus_file: one(directus_files, {
		fields: [intro_gallery.image],
		references: [directus_files.id]
	}),
}));

export const directus_sessionsRelations = relations(directus_sessions, ({one}) => ({
	directus_user: one(directus_users, {
		fields: [directus_sessions.user],
		references: [directus_users.id]
	}),
	directus_share: one(directus_shares, {
		fields: [directus_sessions.share],
		references: [directus_shares.id]
	}),
}));

export const role_permissionsRelations = relations(role_permissions, ({one}) => ({
	role: one(roles, {
		fields: [role_permissions.role_id],
		references: [roles.id]
	}),
	permission: one(permissions, {
		fields: [role_permissions.permission_id],
		references: [permissions.id]
	}),
}));

export const rolesRelations = relations(roles, ({many}) => ({
	role_permissions: many(role_permissions),
}));

export const permissionsRelations = relations(permissions, ({many}) => ({
	role_permissions: many(role_permissions),
}));

export const webshop_preordersRelations = relations(webshop_preorders, ({one, many}) => ({
	transactions: many(transactions),
	directus_user: one(directus_users, {
		fields: [webshop_preorders.user_id],
		references: [directus_users.id]
	}),
	webshop_drop_window: one(webshop_drop_windows, {
		fields: [webshop_preorders.drop_window_id],
		references: [webshop_drop_windows.id]
	}),
	webshop_preorder_lines: many(webshop_preorder_lines),
}));

export const auth_accountsRelations = relations(auth_accounts, ({one}) => ({
	directus_user: one(directus_users, {
		fields: [auth_accounts.user_id],
		references: [directus_users.id]
	}),
}));

export const borrelbar_settingsRelations = relations(borrelbar_settings, ({one}) => ({
	directus_user: one(directus_users, {
		fields: [borrelbar_settings.user_updated],
		references: [directus_users.id]
	}),
}));

export const auth_sessionsRelations = relations(auth_sessions, ({one}) => ({
	directus_user: one(directus_users, {
		fields: [auth_sessions.user_id],
		references: [directus_users.id]
	}),
}));

export const committee_membersRelations = relations(committee_members, ({one}) => ({
	committee: one(committees, {
		fields: [committee_members.committee_id],
		references: [committees.id]
	}),
	directus_user: one(directus_users, {
		fields: [committee_members.user_id],
		references: [directus_users.id]
	}),
}));

export const intro_planning_signupsRelations = relations(intro_planning_signups, ({one}) => ({
	intro_planning: one(intro_planning, {
		fields: [intro_planning_signups.intro_planning_id],
		references: [intro_planning.id]
	}),
	intro_signup: one(intro_signups, {
		fields: [intro_planning_signups.intro_signup_id],
		references: [intro_signups.id]
	}),
	directus_user: one(directus_users, {
		fields: [intro_planning_signups.user_id],
		references: [directus_users.id]
	}),
}));

export const intro_signupsRelations = relations(intro_signups, ({many}) => ({
	intro_planning_signups: many(intro_planning_signups),
}));

export const webshop_product_variantsRelations = relations(webshop_product_variants, ({one, many}) => ({
	webshop_product: one(webshop_products, {
		fields: [webshop_product_variants.product_id],
		references: [webshop_products.id]
	}),
	webshop_preorder_lines: many(webshop_preorder_lines),
}));

export const webshop_productsRelations = relations(webshop_products, ({one, many}) => ({
	webshop_product_variants: many(webshop_product_variants),
	webshop_product_medias: many(webshop_product_media),
	webshop_preorder_lines: many(webshop_preorder_lines),
	webshop_drop_window: one(webshop_drop_windows, {
		fields: [webshop_products.drop_window_id],
		references: [webshop_drop_windows.id]
	}),
}));

export const intro_settingsRelations = relations(intro_settings, ({one}) => ({
	directus_file_info_booklet: one(directus_files, {
		fields: [intro_settings.info_booklet],
		references: [directus_files.id],
		relationName: "intro_settings_info_booklet_directus_files_id"
	}),
	directus_file_planning_image: one(directus_files, {
		fields: [intro_settings.planning_image],
		references: [directus_files.id],
		relationName: "intro_settings_planning_image_directus_files_id"
	}),
}));

export const directus_deploymentsRelations = relations(directus_deployments, ({one, many}) => ({
	directus_user: one(directus_users, {
		fields: [directus_deployments.user_created],
		references: [directus_users.id]
	}),
	directus_deployment_projects: many(directus_deployment_projects),
}));

export const webshop_product_mediaRelations = relations(webshop_product_media, ({one}) => ({
	webshop_product: one(webshop_products, {
		fields: [webshop_product_media.product_id],
		references: [webshop_products.id]
	}),
	directus_file: one(directus_files, {
		fields: [webshop_product_media.asset],
		references: [directus_files.id]
	}),
}));

export const directus_deployment_projectsRelations = relations(directus_deployment_projects, ({one, many}) => ({
	directus_deployment: one(directus_deployments, {
		fields: [directus_deployment_projects.deployment],
		references: [directus_deployments.id]
	}),
	directus_user: one(directus_users, {
		fields: [directus_deployment_projects.user_created],
		references: [directus_users.id]
	}),
	directus_deployment_runs: many(directus_deployment_runs),
}));

export const directus_settingsRelations = relations(directus_settings, ({one}) => ({
	directus_file_project_logo: one(directus_files, {
		fields: [directus_settings.project_logo],
		references: [directus_files.id],
		relationName: "directus_settings_project_logo_directus_files_id"
	}),
	directus_file_public_foreground: one(directus_files, {
		fields: [directus_settings.public_foreground],
		references: [directus_files.id],
		relationName: "directus_settings_public_foreground_directus_files_id"
	}),
	directus_file_public_background: one(directus_files, {
		fields: [directus_settings.public_background],
		references: [directus_files.id],
		relationName: "directus_settings_public_background_directus_files_id"
	}),
	directus_folder: one(directus_folders, {
		fields: [directus_settings.storage_default_folder],
		references: [directus_folders.id]
	}),
	directus_file_public_favicon: one(directus_files, {
		fields: [directus_settings.public_favicon],
		references: [directus_files.id],
		relationName: "directus_settings_public_favicon_directus_files_id"
	}),
	directus_role: one(directus_roles, {
		fields: [directus_settings.public_registration_role],
		references: [directus_roles.id]
	}),
}));

export const directus_deployment_runsRelations = relations(directus_deployment_runs, ({one}) => ({
	directus_deployment_project: one(directus_deployment_projects, {
		fields: [directus_deployment_runs.project],
		references: [directus_deployment_projects.id]
	}),
	directus_user: one(directus_users, {
		fields: [directus_deployment_runs.user_created],
		references: [directus_users.id]
	}),
}));

export const webshop_drop_windowsRelations = relations(webshop_drop_windows, ({many}) => ({
	webshop_preorders: many(webshop_preorders),
	webshop_products: many(webshop_products),
}));

export const webshop_preorder_linesRelations = relations(webshop_preorder_lines, ({one}) => ({
	webshop_preorder: one(webshop_preorders, {
		fields: [webshop_preorder_lines.preorder_id],
		references: [webshop_preorders.id]
	}),
	webshop_product: one(webshop_products, {
		fields: [webshop_preorder_lines.product_id],
		references: [webshop_products.id]
	}),
	webshop_product_variant: one(webshop_product_variants, {
		fields: [webshop_preorder_lines.variant_id],
		references: [webshop_product_variants.id]
	}),
}));

export const intro_groupsRelations = relations(intro_groups, ({one, many}) => ({
	directus_user: one(directus_users, {
		fields: [intro_groups.user_created],
		references: [directus_users.id]
	}),
	intro_group_leaders: many(intro_group_leaders),
	intro_group_members: many(intro_group_members),
}));

export const intro_group_leadersRelations = relations(intro_group_leaders, ({one}) => ({
	intro_group: one(intro_groups, {
		fields: [intro_group_leaders.intro_group_id],
		references: [intro_groups.id]
	}),
	directus_user: one(directus_users, {
		fields: [intro_group_leaders.user_id],
		references: [directus_users.id]
	}),
}));
export const pizza_roundsRelations = relations(pizza_rounds, ({one, many}) => ({
	creator: one(directus_users, {
		fields: [pizza_rounds.creator_id],
		references: [directus_users.id]
	}),
	pizza_orders: many(pizza_orders),
}));

export const pizza_ordersRelations = relations(pizza_orders, ({one}) => ({
	round: one(pizza_rounds, {
		fields: [pizza_orders.round_id],
		references: [pizza_rounds.id]
	}),
	user: one(directus_users, {
		fields: [pizza_orders.user_id],
		references: [directus_users.id]
	}),
}));
