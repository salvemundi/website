import { z } from 'zod';
import { createSelectSchema } from 'drizzle-zod';
import { trips as tripsTable, trip_activities as trip_activitiesTable, trip_groups as trip_groupsTable } from '@salvemundi/db/schema';

const selectTripsSchema = createSelectSchema(tripsTable);
const selectTripActivitiesSchema = createSelectSchema(trip_activitiesTable);
const selectTripGroupsSchema = createSelectSchema(trip_groupsTable);

const coerceBoolean = (defaultValue: boolean) =>
    z.preprocess((value) => {
        if (value === undefined || value === null) return defaultValue;
        if (typeof value === 'boolean') return value;
        if (value === 'true' || value === '1' || value === 'on') return true;
        if (value === 'false' || value === '0' || value === 'off') return false;
        return Boolean(value);
    }, z.boolean());

const normalizeComparableDate = (value: string | null | undefined): string | null => {
    if (!value) return null;
    const trimmed = value.trim();
    const match = /^(\d{4}-\d{2}-\d{2})/.exec(trimmed);
    return match ? match[1] : null;
};

const validateTripDateRange = (
    data: { start_date?: string | null; end_date?: string | null },
    ctx: z.RefinementCtx
): void => {
    const start = normalizeComparableDate(data.start_date);
    const end = normalizeComparableDate(data.end_date);
    if (start && end && end < start) {
        ctx.addIssue({
            code: 'custom',
            path: ['end_date'],
            message: 'Einddatum mag niet vóór de startdatum liggen.',
        });
    }
};

const tripBaseSchema = selectTripsSchema.extend({
    id: z.coerce.number().int(),
    description: z.preprocess((value) => {
        if (value === null || value === undefined || value === '') return null;
        if (typeof value === 'string') return value;
        if (typeof value === 'number' || typeof value === 'boolean') return String(value);
        return null;
    }, z.string().nullable().optional()),
    image: z.preprocess((value) => {
        if (!value) return null;
        if (typeof value === 'object' && 'id' in value && typeof value.id === 'string') {
            return {
                id: value.id,
                type: 'type' in value && typeof value.type === 'string' ? value.type : null
            };
        }
        return typeof value === 'string' ? value : null;
    }, z.union([
        z.string(),
        z.object({
            id: z.string(),
            type: z.string().nullable().optional()
        })
    ]).nullable().optional()),
    start_date: z.preprocess((value) => {
        if (value === null || value === undefined || value === '') return null;
        if (typeof value === 'string') return value;
        if (typeof value === 'number' || typeof value === 'boolean') return String(value);
        return null;
    }, z.string().nullable().optional()),
    end_date: z.preprocess((value) => {
        if (value === null || value === undefined || value === '') return null;
        if (typeof value === 'string') return value;
        if (typeof value === 'number' || typeof value === 'boolean') return String(value);
        return null;
    }, z.string().nullable().optional()),
    registration_start_date: z.preprocess((value) => {
        if (value === null || value === undefined || value === '') return null;
        if (typeof value === 'string') return value;
        if (typeof value === 'number' || typeof value === 'boolean') return String(value);
        return null;
    }, z.string().nullable().optional()),
    status: z.string().nullable().optional(),
    created_at: z.string().nullable().optional(),
    updated_at: z.string().nullable().optional(),
    registration_open: coerceBoolean(false).optional(),
    is_bus_trip: coerceBoolean(false).optional(),
    allow_final_payments: coerceBoolean(false).optional(),
    allow_deposit_payments: coerceBoolean(false).optional(),
    allow_group_selection: coerceBoolean(false).optional(),
    show_group_members: coerceBoolean(true).optional(),
    max_participants: z.coerce.number().int().nonnegative('Maximaal aantal deelnemers mag niet negatief zijn'),
    max_crew: z.coerce.number().int().nonnegative('Maximaal aantal crew mag niet negatief zijn').nullable().optional(),
    base_price: z.coerce.number().nonnegative('Totale prijs mag niet negatief zijn').optional().nullable(),
    crew_discount: z.coerce.number().nonnegative('Crewkorting mag niet negatief zijn').optional().nullable(),
    deposit_amount: z.coerce.number().nonnegative('Aanbetaling mag niet negatief zijn').optional().nullable(),
    location: z.string().nullable().optional(),
});

export const tripSchema = tripBaseSchema.superRefine(validateTripDateRange);
export const createTripInputSchema = tripBaseSchema.omit({ id: true }).superRefine(validateTripDateRange);
export const updateTripInputSchema = tripBaseSchema.omit({ id: true }).partial().superRefine(validateTripDateRange);

export type Trip = z.infer<typeof tripSchema>;
export type BeheerTrip = Trip;

export const tripActivityOptionSchema = z.object({
    id: z.string().optional().nullable(),
    name: z.string().optional().nullable(),
    price: z.coerce.number().nonnegative('Optieprijs mag niet negatief zijn').optional().nullable(),
});
export type TripActivityOption = z.infer<typeof tripActivityOptionSchema>;

export const tripActivitySchema = selectTripActivitiesSchema.extend({
    id: z.coerce.number().int(),
    trip_id: z.coerce.number().int().nullable().optional(),
    name: z.string().nullable().optional(),
    description: z.string().nullable().optional(),
    price: z.preprocess((value) => {
        if (value === null || value === undefined || value === '') return 0;
        if (typeof value === 'number') return value;
        const parsed = Number(value);
        return isNaN(parsed) ? 0 : parsed;
    }, z.number().nonnegative().optional().nullable()),
    image: z.preprocess((value) => {
        if (!value) return null;
        if (typeof value === 'object' && 'id' in value && typeof value.id === 'string') {
            return {
                id: value.id,
                type: 'type' in value && typeof value.type === 'string' ? value.type : null
            };
        }
        return typeof value === 'string' ? value : null;
    }, z.union([
        z.string(),
        z.object({
            id: z.string(),
            type: z.string().nullable().optional()
        })
    ]).nullable().optional()),
    max_participants: z.coerce.number().int().nonnegative('Maximaal aantal deelnemers mag niet negatief zijn').nullable().optional(),
    is_active: z.preprocess((value) => {
        if (value === undefined || value === null) return true;
        if (typeof value === 'boolean') return value;
        if (value === 'true' || value === '1' || value === 'on') return true;
        if (value === 'false' || value === '0' || value === 'off') return false;
        return Boolean(value);
    }, z.boolean().optional().nullable()),
    display_order: z.coerce.number().int().nullable().optional(),
    options: z.preprocess((value) => {
        if (typeof value === 'string') {
            try {
                return JSON.parse(value);
            } catch {
                return [];
            }
        }
        return Array.isArray(value) ? value : [];
    }, z.array(tripActivityOptionSchema).optional().nullable()),
    max_selections: z.coerce.number().int().nullable().optional(),
    created_at: z.string().nullable().optional(),
    updated_at: z.string().nullable().optional(),
});

export const createTripActivityInputSchema = tripActivitySchema
    .omit({ id: true })
    .extend({
        name: z.string().trim().min(1, 'Naam is verplicht'),
    });
export const updateTripActivityInputSchema = tripActivitySchema.omit({ id: true }).partial();

export type TripActivity = z.infer<typeof tripActivitySchema>;
export type BeheerTripActivity = TripActivity;

export const TRIP_SIGNUP_ROLES = ['participant', 'crew'] as const;
export type TripSignupRole = typeof TRIP_SIGNUP_ROLES[number];

export const TRIP_SIGNUP_STATUSES = ['registered', 'waitlist', 'confirmed', 'cancelled'] as const;
export type TripSignupStatus = typeof TRIP_SIGNUP_STATUSES[number];

export const TRIP_PAYMENT_TYPES = ['deposit', 'final'] as const;
export type TripPaymentType = typeof TRIP_PAYMENT_TYPES[number];

export const TRIP_GROUP_TYPES = ['room', 'bus'] as const;
export type TripGroupType = typeof TRIP_GROUP_TYPES[number];

export const tripGroupSchema = selectTripGroupsSchema.extend({
    id: z.coerce.number().int(),
    trip_id: z.coerce.number().int(),
    type: z.enum(TRIP_GROUP_TYPES),
    name: z.string().trim().min(1, 'Naam is verplicht').max(255, 'Naam is te lang'),
    capacity: z.coerce.number().int().min(1, 'Capaciteit moet minimaal 1 zijn').max(500, 'Capaciteit is te hoog'),
    notes: z.string().trim().max(2000, 'Notitie is te lang').nullable().optional(),
    is_locked: coerceBoolean(false),
    display_order: z.coerce.number().int().min(0).default(0),
});
export type TripGroup = z.infer<typeof tripGroupSchema>;

export const createTripGroupSchema = z.object({
    trip_id: z.coerce.number().int().positive('Ongeldige reis'),
    type: z.enum(TRIP_GROUP_TYPES),
    name: z.string().trim().min(1, 'Naam is verplicht').max(255, 'Naam is te lang'),
    capacity: z.coerce.number().int().min(1, 'Capaciteit moet minimaal 1 zijn').max(500, 'Capaciteit is te hoog'),
    notes: z.string().trim().max(2000, 'Notitie is te lang').nullable().optional(),
    is_locked: coerceBoolean(false).default(false),
    display_order: z.coerce.number().int().min(0).default(0),
});
export type CreateTripGroupInput = z.infer<typeof createTripGroupSchema>;

export const updateTripGroupSchema = z.object({
    id: z.coerce.number().int().positive('Ongeldige groep'),
    name: z.string().trim().min(1, 'Naam is verplicht').max(255, 'Naam is te lang').optional(),
    capacity: z.coerce.number().int().min(1, 'Capaciteit moet minimaal 1 zijn').max(500, 'Capaciteit is te hoog').optional(),
    notes: z.string().trim().max(2000, 'Notitie is te lang').nullable().optional(),
    is_locked: coerceBoolean(false).optional(),
    display_order: z.coerce.number().int().min(0).optional(),
});
export type UpdateTripGroupInput = z.infer<typeof updateTripGroupSchema>;

export const assignTripGroupSchema = z.object({
    tripId: z.coerce.number().int().positive('Ongeldige reis'),
    signupId: z.coerce.number().int().positive('Ongeldige aanmelding'),
    type: z.enum(TRIP_GROUP_TYPES),
    groupId: z.coerce.number().int().positive().nullable(),
});
export type AssignTripGroupInput = z.infer<typeof assignTripGroupSchema>;

export const TRIP_GROUP_MAIL_AUDIENCES = ['guests_only', 'assigned_only', 'all_deposit_paid'] as const;
export type TripGroupMailAudience = typeof TRIP_GROUP_MAIL_AUDIENCES[number];

export const sendTripGroupingMailSchema = z.object({
    tripId: z.coerce.number().int().positive('Ongeldige reis'),
    audience: z.enum(TRIP_GROUP_MAIL_AUDIENCES),
});
export type SendTripGroupingMailInput = z.infer<typeof sendTripGroupingMailSchema>;

export const updateTripSignupStatusSchema = z.object({
    signupId: z.coerce.number().int().positive('Ongeldige aanmelding'),
    status: z.enum(TRIP_SIGNUP_STATUSES, { message: 'Ongeldige status' }),
});
export type UpdateTripSignupStatusInput = z.infer<typeof updateTripSignupStatusSchema>;

export const updateTripSignupActivitiesSchema = z.object({
    signupId: z.coerce.number().int().positive('Ongeldige aanmelding'),
    activityIds: z.array(z.coerce.number().int().positive('Ongeldige activiteit')).max(50, 'Maximaal 50 activiteiten toegestaan'),
});
export type UpdateTripSignupActivitiesInput = z.infer<typeof updateTripSignupActivitiesSchema>;

export const sendTripPaymentEmailSchema = z.object({
    signupId: z.coerce.number().int().positive('Ongeldige aanmelding'),
    tripId: z.coerce.number().int().positive('Ongeldige reis'),
    paymentType: z.enum(TRIP_PAYMENT_TYPES, { message: 'Ongeldig betaaltype' }),
});
export type SendTripPaymentEmailInput = z.infer<typeof sendTripPaymentEmailSchema>;

export const sendBulkTripPaymentEmailsSchema = z.object({
    tripId: z.coerce.number().int().positive('Ongeldige reis'),
    signupIds: z
        .array(z.coerce.number().int().positive('Ongeldige aanmelding'))
        .min(1, 'Selecteer minimaal één deelnemer')
        .max(500, 'Maximaal 500 deelnemers per keer'),
    paymentType: z.enum(TRIP_PAYMENT_TYPES, { message: 'Ongeldig betaaltype' }),
});
export type SendBulkTripPaymentEmailsInput = z.infer<typeof sendBulkTripPaymentEmailsSchema>;

export const sendBulkTripEmailSchema = z.object({
    tripId: z.coerce.number().int().positive('Ongeldige reis'),
    recipients: z
        .array(
            z.object({
                email: z.email('Ongeldig e-mailadres'),
                name: z.string().trim().min(1, 'Naam is verplicht').max(200, 'Naam is te lang'),
            })
        )
        .min(1, 'Selecteer minimaal één ontvanger')
        .max(500, 'Maximaal 500 ontvangers per keer'),
    subject: z.string().trim().min(1, 'Onderwerp is verplicht').max(200, 'Onderwerp is te lang'),
    message: z.string().trim().min(1, 'Bericht is verplicht').max(20000, 'Bericht is te lang'),
});
export type SendBulkTripEmailInput = z.infer<typeof sendBulkTripEmailSchema>;

export interface TripGroupingMailCandidate {
    id: number;
    email?: string | null;
    status: string;
    deposit_paid: boolean | null;
    directus_relations: string | null;
    room_id: number | null;
    bus_id: number | null;
}

export interface TripGroupingMailAudienceSummary {
    totalRecipients: number;
    withoutRoomCount: number;
    withoutBusCount: number;
}

export function filterTripGroupingMailRecipients<T extends TripGroupingMailCandidate>(
    signups: readonly T[],
    audience: TripGroupMailAudience,
    isBusTrip: boolean
): T[] {
    return signups.filter((signup) => {
        if (signup.status === 'cancelled' || signup.status === 'waitlist') return false;
        if (signup.deposit_paid !== true) return false;
        if (!signup.email || !signup.email.trim()) return false;

        if (audience === 'guests_only') {
            return signup.directus_relations === null || signup.directus_relations === '';
        }

        if (audience === 'assigned_only') {
            return signup.room_id !== null || (isBusTrip && signup.bus_id !== null);
        }

        return true;
    });
}

export function summarizeTripGroupingMailAudience<T extends TripGroupingMailCandidate>(
    signups: readonly T[],
    audience: TripGroupMailAudience,
    isBusTrip: boolean
): TripGroupingMailAudienceSummary {
    const recipients = filterTripGroupingMailRecipients(signups, audience, isBusTrip);
    let withoutRoomCount = 0;
    let withoutBusCount = 0;

    for (const recipient of recipients) {
        if (recipient.room_id === null) withoutRoomCount++;
        if (isBusTrip && recipient.bus_id === null) withoutBusCount++;
    }

    return {
        totalRecipients: recipients.length,
        withoutRoomCount,
        withoutBusCount,
    };
}


