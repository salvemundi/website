import { z } from 'zod';
import {
    TRIP_SIGNUP_ROLES,
    TRIP_SIGNUP_STATUSES,
} from '../forms/trip.forms';
export {
    TRIP_SIGNUP_ROLES,
    TRIP_SIGNUP_STATUSES,
    reisSiteSettingsSchema,
    reisSignupFormSchema,
    createReisPaymentEnrichmentSchema,
    reisPaymentEnrichmentSchema,
    selectParticipantTripGroupSchema,
} from '../forms/trip.forms';
export type {
    TripSignupRole,
    TripSignupStatus,
    ReisSiteSettings,
    ReisSignupForm,
    ReisPaymentEnrichmentValidationOptions,
    ReisPaymentEnrichment,
    SelectParticipantTripGroupInput,
} from '../forms/trip.forms';
import { createSelectSchema } from 'drizzle-zod';
import { trip_signups as trip_signupsTable, trip_signup_activities as trip_signup_activitiesTable } from '@salvemundi/db/schema';

const selectTripSignupsSchema = createSelectSchema(trip_signupsTable);
const selectTripSignupActivitiesSchema = createSelectSchema(trip_signup_activitiesTable);

export const tripSignupSchema = selectTripSignupsSchema.extend({
    first_name: z.string().min(1, 'Voornaam is verplicht'),
    last_name: z.string().min(1, 'Achternaam is verplicht'),
    email: z.string().email('Ongeldig e-mailadres'),
    role: z.enum(TRIP_SIGNUP_ROLES).default('participant'),
    status: z.enum(TRIP_SIGNUP_STATUSES).default('registered'),
    access_token: z.string().nullable().optional(),
});
export type TripSignup = z.infer<typeof tripSignupSchema>;

export const tripSignupActivityDbSchema = selectTripSignupActivitiesSchema.extend({
    selected_options: z.unknown()
});
export type TripSignupActivity = z.infer<typeof tripSignupActivityDbSchema>;
