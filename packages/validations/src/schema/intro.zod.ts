import { z } from 'zod';
import { dateOfBirthSchema, phoneNumberSchema } from './shared.zod';
import { createSelectSchema } from 'drizzle-zod';
import { intro_signups as intro_signupsTable, intro_parent_signups as intro_parent_signupsTable, intro_blogs as intro_blogsTable, intro_planning as intro_planningTable, intro_confidants as intro_confidantsTable, intro_gallery as intro_galleryTable, intro_groups as intro_groupsTable, intro_group_leaders as intro_group_leadersTable, intro_group_members as intro_group_membersTable, intro_group_attendance as intro_group_attendanceTable, intro_group_member_notes as intro_group_member_notesTable, intro_group_attendance_log as intro_group_attendance_logTable } from '@salvemundi/db/schema';

const selectIntroSignupsSchema = createSelectSchema(intro_signupsTable);
const selectIntroParentSignupsSchema = createSelectSchema(intro_parent_signupsTable);
const selectIntroBlogsSchema = createSelectSchema(intro_blogsTable);
const selectIntroPlanningSchema = createSelectSchema(intro_planningTable);
const selectIntroConfidantsSchema = createSelectSchema(intro_confidantsTable);
const selectIntroGallerySchema = createSelectSchema(intro_galleryTable);
const selectIntroGroupsSchema = createSelectSchema(intro_groupsTable);
const selectIntroGroupLeadersSchema = createSelectSchema(intro_group_leadersTable);
const selectIntroGroupMembersSchema = createSelectSchema(intro_group_membersTable);
const selectIntroGroupAttendanceSchema = createSelectSchema(intro_group_attendanceTable);
const selectIntroGroupMemberNotesSchema = createSelectSchema(intro_group_member_notesTable);
const selectIntroGroupAttendanceLogSchema = createSelectSchema(intro_group_attendance_logTable);

export const introSignupFormSchema = z.object({
    voornaam: z.string().min(1, 'Voornaam is verplicht'),
    tussenvoegsel: z.string().optional(),
    achternaam: z.string().min(1, 'Achternaam is verplicht'),
    geboortedatum: dateOfBirthSchema,
    email: z.string().email('Ongeldig e-mailadres'),
    telefoonnummer: phoneNumberSchema,
    favorieteGif: z.string().url('Ongeldige URL').optional().or(z.literal('')),
    website: z.string().optional(),
});

export type IntroSignupForm = z.infer<typeof introSignupFormSchema>;

export const introParentSignupFormSchema = z.object({
    telefoonnummer: phoneNumberSchema,
    motivation: z.string().min(1, 'Motivatie is verplicht'),
});

export type IntroParentSignupForm = z.infer<typeof introParentSignupFormSchema>;

// --- Intro Signups Schemas ---

export const introSignupSchema = selectIntroSignupsSchema.extend({
    id: z.coerce.number(),
    email: z.string().email(),
    status: z.string().nullable().optional().default('registered'),
    approved: z.boolean().nullable().optional().default(false),
});

export type IntroSignup = z.infer<typeof introSignupSchema>;

export const introParentSignupSchema = selectIntroParentSignupsSchema.omit({
    date_updated: true,
    user_created: true,
    user_updated: true,
}).extend({
    id: z.coerce.number(),
    email: z.string().email(),
});

export type IntroParentSignup = z.infer<typeof introParentSignupSchema>;

export const introBlogSchema = selectIntroBlogsSchema.omit({
    date_updated: true,
    user_created: true,
    user_updated: true,
}).partial({
    status: true,
    sort: true,
    slug: true,
    excerpt: true,
    meta_title: true,
    meta_description: true,
    views_count: true,
    created_at: true,
    updated_at: true,
    likes: true,
}).extend({
    id: z.coerce.number().optional(),
    title: z.string().min(1, 'Titel is verplicht'),
    content: z.string().min(1, 'Content is verplicht'),
    blog_type: z.enum(['update', 'pictures', 'event', 'announcement']).default('update'),
    image: z.any().optional(), // Can be Directus asset ID or object
    is_published: z.boolean().default(false),
});

export type IntroBlog = z.infer<typeof introBlogSchema>;

export const introPlanningSchema = selectIntroPlanningSchema.omit({
    date_created: true,
    date_updated: true,
    user_created: true,
    user_updated: true,
}).partial({
    status: true,
    sort: true,
    day: true,
    time_end: true,
    location: true,
    sort_order: true,
    color: true,
    capacity: true,
    signup_required: true,
    created_at: true,
    updated_at: true,
    icon: true,
    is_mandatory: true,
    description: true,
}).extend({
    id: z.coerce.number(),
    date: z.string().min(1, 'Datum is verplicht'),
    time_start: z.string().min(1, 'Starttijd is verplicht'),
    title: z.string().min(1, 'Titel is verplicht'),
    description: z.string().nullable().optional(),
});

export const introPlanningFormSchema = introPlanningSchema.omit({ id: true });
export type IntroPlanningItem = z.infer<typeof introPlanningSchema>;
export type IntroPlanningForm = z.infer<typeof introPlanningFormSchema>;

export const introConfidantSchema = selectIntroConfidantsSchema.omit({
    created_at: true,
    updated_at: true,
}).partial({
    phone_number: true,
    image: true,
    sort_order: true,
    is_active: true,
}).extend({
    id: z.coerce.number(),
    name: z.string().min(1, 'Naam is verplicht'),
    email: z.string().email('Ongeldig e-mailadres').nullable().optional().or(z.literal('')),
    bio: z.string().nullable().optional(),
});

export const introConfidantFormSchema = introConfidantSchema.omit({ id: true });
export type IntroConfidant = z.infer<typeof introConfidantSchema>;
export type IntroConfidantForm = z.infer<typeof introConfidantFormSchema>;

export const introGalleryItemSchema = selectIntroGallerySchema.extend({
    id: z.coerce.number(),
    image: z.string().uuid(),
    alt: z.string().max(255).nullable().optional(),
    sort_order: z.coerce.number().int().default(0),
});

export type IntroGalleryItem = z.infer<typeof introGalleryItemSchema>;

export const introGalleryUpdateSchema = z.object({
    alt: z.string().trim().max(255).nullable().optional(),
    sort_order: z.coerce.number().int().min(0).optional(),
});

export const introGalleryReorderSchema = z.object({
    orderedIds: z.array(z.coerce.number().int().positive()).min(1),
});

// --- Intro Groups (aanwezigheid) ---

export const introGroupSchema = selectIntroGroupsSchema.extend({
    id: z.coerce.number(),
    name: z.string().min(1, 'Naam is verplicht'),
    notes: z.string().nullable().optional(),
});

export const introGroupFormSchema = introGroupSchema.omit({ id: true, created_at: true, updated_at: true, user_created: true });
export type IntroGroup = z.infer<typeof introGroupSchema>;
export type IntroGroupForm = z.infer<typeof introGroupFormSchema>;

export const introGroupLeaderSchema = selectIntroGroupLeadersSchema.extend({
    id: z.coerce.number(),
    intro_group_id: z.coerce.number(),
});

export type IntroGroupLeader = z.infer<typeof introGroupLeaderSchema>;

export const introGroupMemberSchema = selectIntroGroupMembersSchema.extend({
    id: z.coerce.number(),
    intro_group_id: z.coerce.number(),
    name: z.string().min(1, 'Naam is verplicht'),
});

export type IntroGroupMember = z.infer<typeof introGroupMemberSchema>;

export const introGroupAttendanceStatusEnum = z.enum(['not_reported', 'present', 'went_home', 'home', 'staying_out']);
export type IntroGroupAttendanceStatus = z.infer<typeof introGroupAttendanceStatusEnum>;

export const introGroupAttendanceSchema = selectIntroGroupAttendanceSchema.extend({
    id: z.coerce.number(),
    intro_group_member_id: z.coerce.number(),
    date: z.string().min(1, 'Datum is verplicht'),
    status: introGroupAttendanceStatusEnum,
});

export type IntroGroupAttendance = z.infer<typeof introGroupAttendanceSchema>;

export const introGroupMemberNoteSchema = selectIntroGroupMemberNotesSchema.extend({
    id: z.coerce.number(),
    intro_group_member_id: z.coerce.number(),
    note: z.string().min(1, 'Notitie mag niet leeg zijn'),
});

export type IntroGroupMemberNote = z.infer<typeof introGroupMemberNoteSchema>;

export interface IntroGroupMemberNoteWithAuthor extends IntroGroupMemberNote {
    author_name: string | null;
}

export const introGroupAttendanceLogSchema = selectIntroGroupAttendanceLogSchema.extend({
    id: z.coerce.number(),
    intro_group_member_id: z.coerce.number(),
    date: z.string().min(1, 'Datum is verplicht'),
    status: introGroupAttendanceStatusEnum,
});

export type IntroGroupAttendanceLog = z.infer<typeof introGroupAttendanceLogSchema>;

export interface IntroGroupAttendanceLogWithAuthor extends IntroGroupAttendanceLog {
    author_name: string | null;
}

export interface IntroGroupLeaderInfo {
    user_id: string;
    first_name: string;
    last_name: string;
}

export interface IntroGroupMemberWithAttendance extends IntroGroupMember {
    attendance: IntroGroupAttendance | null;
}

export interface IntroGroupWithDetails extends IntroGroup {
    leaders: IntroGroupLeaderInfo[];
    member_count: number;
}

