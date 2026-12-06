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

export const tripSchema = selectTripsSchema.extend({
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
    registration_open: coerceBoolean(false).optional(),
    allow_group_selection: coerceBoolean(false).optional(),
    show_group_members: coerceBoolean(true).optional(),
    max_participants: z.coerce.number().int(),
    base_price: z.coerce.number().nonnegative().optional().nullable(),
    crew_discount: z.coerce.number().nonnegative().optional().nullable(),
    deposit_amount: z.coerce.number().nonnegative().optional().nullable(),
    location: z.string().nullable().optional(),
});

export type Trip = z.infer<typeof tripSchema>;
export type BeheerTrip = Trip;

export const tripActivityOptionSchema = z.object({
    id: z.string().optional().nullable(),
    name: z.string().optional().nullable(),
    price: z.coerce.number().optional().nullable(),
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
    max_participants: z.coerce.number().int().nullable().optional(),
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
});

export type TripActivity = z.infer<typeof tripActivitySchema>;
export type BeheerTripActivity = TripActivity;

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


