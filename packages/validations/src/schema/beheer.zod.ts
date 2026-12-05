import { z } from 'zod';
import { createInsertSchema, createSelectSchema } from 'drizzle-zod';
import { events as eventsTable, directus_users as directus_usersTable, committee_members as committee_membersTable, event_signups as event_signupsTable } from '@salvemundi/db/schema';

const insertEventsSchema = createInsertSchema(eventsTable);
const selectDirectusUsersSchema = createSelectSchema(directus_usersTable);
const selectCommitteeMembersSchema = createSelectSchema(committee_membersTable);
const selectEventSignupsSchema = createSelectSchema(event_signupsTable);

export const BeheerActivitySchema = insertEventsSchema.extend({
    id: z.coerce.number(),
    max_sign_ups: z.coerce.number().optional().nullable(),
    price_members: z.coerce.number().optional().nullable(),
    price_non_members: z.coerce.number().optional().nullable(),
    only_members: z.coerce.boolean().optional().default(false),
    committee_id: z.coerce.number().optional().nullable(),
    image: z.union([
        z.string(),
        z.object({
            id: z.string(),
            type: z.string().nullable().optional()
        })
    ]).optional().nullable(),
    committee_name: z.string().optional().nullable(),
    signup_count: z.coerce.number().optional().default(0),
    status: z.enum(['published', 'draft', 'archived', 'scheduled']).optional().nullable(),
});

export type BeheerActivity = z.infer<typeof BeheerActivitySchema>;

export const BeheerMemberSchema = selectDirectusUsersSchema.pick({
    id: true,
    first_name: true,
    last_name: true,
    date_of_birth: true,
    membership_expiry: true,
    membership_status: true,
    status: true,
    phone_number: true,
    avatar: true,
    entra_id: true,
    minecraft_username: true,
}).extend({
    email: z.string().email(),
});

export type BeheerMember = z.infer<typeof BeheerMemberSchema>;

export const CommitteeMembershipSchema = selectCommitteeMembersSchema.extend({
    id: z.coerce.string(),
    committee_id: z.object({
        id: z.coerce.string(),
        name: z.string(),
        is_visible: z.boolean(),
        azure_group_id: z.string().nullable().optional(),
    }),
});

export type CommitteeMembership = z.infer<typeof CommitteeMembershipSchema>;

export const BeheerSignupSchema = selectEventSignupsSchema.extend({
    id: z.coerce.number(),
    event_id: z.object({
        id: z.coerce.string(),
        name: z.string(),
        event_date: z.string(),
    }),
});

export type BeheerSignup = z.infer<typeof BeheerSignupSchema>;
