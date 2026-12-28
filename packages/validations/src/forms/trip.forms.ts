import { z } from 'zod';
import { dateOfBirthSchema, phoneNumberSchema } from '../schema/shared.zod';

export const TRIP_SIGNUP_ROLES = ['participant', 'crew'] as const;
export type TripSignupRole = typeof TRIP_SIGNUP_ROLES[number];

export const TRIP_SIGNUP_STATUSES = ['registered', 'waitlist', 'confirmed', 'cancelled'] as const;
export type TripSignupStatus = typeof TRIP_SIGNUP_STATUSES[number];

export const TRIP_PAYMENT_TYPES = ['deposit', 'final'] as const;
export type TripPaymentType = typeof TRIP_PAYMENT_TYPES[number];

export const TRIP_GROUP_TYPES = ['room', 'bus'] as const;
export type TripGroupType = typeof TRIP_GROUP_TYPES[number];

export const TRIP_GROUP_MAIL_AUDIENCES = ['guests_only', 'assigned_only', 'all_deposit_paid'] as const;
export type TripGroupMailAudience = typeof TRIP_GROUP_MAIL_AUDIENCES[number];

export const reisSiteSettingsSchema = z.object({
    id: z.string().optional(),
    show: z.boolean(),
    disabled_message: z.string().nullable().optional(),
});
export type ReisSiteSettings = z.infer<typeof reisSiteSettingsSchema>;

const reisDateOfBirthSchema = dateOfBirthSchema.refine(dateOfBirthValue => {
    if (!dateOfBirthValue) return true;
    const dob = new Date(dateOfBirthValue);
    const eighteenYearsAgo = new Date();
    eighteenYearsAgo.setFullYear(eighteenYearsAgo.getFullYear() - 18);
    return dob <= eighteenYearsAgo;
}, {
    message: 'Je moet minimaal 18 jaar oud zijn voor deze reis.'
});

export const reisSignupFormSchema = z.object({
    trip_id: z.number().min(1, 'Trip is verplicht'),
    first_name: z.string().min(1, 'Voornaam is verplicht'),
    last_name: z.string().min(1, 'Achternaam is verplicht'),
    email: z.email(),
    phone_number: phoneNumberSchema,
    date_of_birth: reisDateOfBirthSchema,
    terms_accepted: z.boolean().refine(termsValue => termsValue === true, {
        message: 'Je moet de algemene voorwaarden accepteren.',
    }),
    website: z.string().optional(),
});

const ISO_DATE_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;

function parseStrictIsoDate(value: string): Date | null {
    const trimmed = value.trim();
    const match = ISO_DATE_REGEX.exec(trimmed);
    if (!match) return null;

    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const parsed = new Date(Date.UTC(year, month - 1, day));

    if (
        Number.isNaN(parsed.getTime()) ||
        parsed.getUTCFullYear() !== year ||
        parsed.getUTCMonth() !== month - 1 ||
        parsed.getUTCDate() !== day
    ) {
        return null;
    }

    return parsed;
}

const reisPaymentEnrichmentBaseSchema = z.object({
    first_name: z.string().trim().min(1, 'Voornaam is verplicht'),
    last_name: z.string().trim().min(1, 'Achternaam is verplicht'),
    phone_number: phoneNumberSchema,
    date_of_birth: reisDateOfBirthSchema,
    id_document: z.string().optional().nullable(),
    document_number: z.string().nullable().optional(),
    document_expiry_date: z.string().nullable().optional(),
    extra_luggage: z.boolean().optional().nullable(),
    allergies: z.string().optional().nullable(),
    special_notes: z.string().optional().nullable(),
    willing_to_drive: z.boolean().optional().nullable(),
    is_bus_trip: z.boolean().optional().nullable(),
});

export interface ReisPaymentEnrichmentValidationOptions {
    isBusTrip?: boolean;
    tripEndDate?: string | null;
}

export function createReisPaymentEnrichmentSchema(options?: ReisPaymentEnrichmentValidationOptions) {
    return reisPaymentEnrichmentBaseSchema.superRefine((data, ctx) => {
        const isBusTrip = options?.isBusTrip !== undefined ? options.isBusTrip : Boolean(data.is_bus_trip);
        if (isBusTrip) return;

        if (!data.id_document || data.id_document === 'none') {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                message: 'Maak een keuze voor het ID-document.',
                path: ['id_document'],
            });
        }

        if (!data.document_number || data.document_number.trim().length === 0) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                message: 'Documentnummer is verplicht.',
                path: ['document_number'],
            });
        }

        if (!data.document_expiry_date || data.document_expiry_date.trim().length === 0) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                message: 'Verloopdatum is verplicht.',
                path: ['document_expiry_date'],
            });
            return;
        }

        const expiryDate = parseStrictIsoDate(data.document_expiry_date);
        if (!expiryDate) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                message: 'Vul een geldige verloopdatum in (JJJJ-MM-DD).',
                path: ['document_expiry_date'],
            });
            return;
        }

        const normalizedTripEnd = options?.tripEndDate ? options.tripEndDate.slice(0, 10) : null;
        const tripEnd = normalizedTripEnd ? parseStrictIsoDate(normalizedTripEnd) : null;

        if (tripEnd) {
            if (expiryDate < tripEnd) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    message: 'Document moet geldig zijn tot tenminste het einde van de reis.',
                    path: ['document_expiry_date'],
                });
            }

            const maxExpiry = new Date(Date.UTC(tripEnd.getUTCFullYear() + 15, tripEnd.getUTCMonth(), tripEnd.getUTCDate()));
            if (expiryDate > maxExpiry) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    message: 'Vervaldatum ligt te ver in de toekomst (max 15 jaar).',
                    path: ['document_expiry_date'],
                });
            }
            return;
        }

        const now = new Date();
        const todayUtc = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
        if (expiryDate <= todayUtc) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                message: 'Document moet nog geldig zijn.',
                path: ['document_expiry_date'],
            });
        }
    });
}

export const reisPaymentEnrichmentSchema = createReisPaymentEnrichmentSchema();

export const selectParticipantTripGroupSchema = z.object({
    signupId: z.coerce.number().int().positive('Ongeldige aanmelding'),
    type: z.enum(TRIP_GROUP_TYPES),
    groupId: z.coerce.number().int().positive('Ongeldige groep').nullable(),
    token: z.string().trim().min(1).max(255).optional(),
});

export type ReisSignupForm = z.infer<typeof reisSignupFormSchema>;
export type ReisPaymentEnrichment = z.infer<typeof reisPaymentEnrichmentSchema>;
export type SelectParticipantTripGroupInput = z.infer<typeof selectParticipantTripGroupSchema>;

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
