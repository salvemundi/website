'use server';

import 'server-only';
import { z } from 'zod';
import { revalidatePath, revalidateTag } from 'next/cache';
import { tripSignupSchema, type TripSignupActivity } from '@salvemundi/validations/schema/trip.zod';
import {
    updateTripSignupActivitiesSchema,
    updateTripSignupStatusSchema,
    type UpdateTripSignupActivitiesInput,
    type UpdateTripSignupStatusInput,
} from '@salvemundi/validations/schema/beheer-trip.zod';
import { requireBeheerFeature } from '@/server/auth/auth-utils';
import { withBeheerAction, type ActionFailureResult, type ActionFieldErrors } from '@/server/actions/action-wrapper';
import {
    fetchAllTripSignupsDb,
    fetchTripSignupByIdDb,
    fetchTripSignupActivitiesDb,
    updateTripSignupDb,
    deleteTripSignupDb,
    fetchSelectedSignupActivitiesDb,
    type EnrichedTripSignupActivity,
} from '@/server/internal/reis/reis-signup-db.utils';
import { fetchTripByIdDb } from '@/server/internal/reis/reis-trip-db.utils';
import { fetchTripGroupsDb } from '@/server/internal/reis/reis-group-db.utils';
import { groupActivitiesBySignup } from '@/server/internal/reis/reis-mapping';
import {
    buildReisSignupsCsv,
    buildTripGroupingCsv,
    sanitizeTripSignupForAccess,
    type BeheerTripSignup,
} from '@/server/internal/reis/reis-export.utils';
import { canExportFeature } from '@/shared/lib/permissions';
import type { CsvExportResult } from '@/shared/lib/utils/csv';
import { db, schema } from '@salvemundi/db';
import { and, eq, inArray } from 'drizzle-orm';
import { normalizeDate } from '@/lib/utils/date-utils';
import { parseOptionalFormBoolean } from '@/lib/reis/trip-beheer.utils';
import { safeConsoleError } from '@/server/utils/logger';

export async function getTripSignups(tripId: number): Promise<BeheerTripSignup[]> {
    const { user } = await requireBeheerFeature('reis');
    const canViewSensitiveDocs = canExportFeature(user.committees, 'reis');
    const signups = await fetchAllTripSignupsDb(tripId);
    return signups.map((s) => sanitizeTripSignupForAccess(s, canViewSensitiveDocs));
}

export async function getTripSignup(id: number): Promise<BeheerTripSignup | null> {
    const { user } = await requireBeheerFeature('reis');
    const canViewSensitiveDocs = canExportFeature(user.committees, 'reis');
    const signup = await fetchTripSignupByIdDb(id);
    return signup ? sanitizeTripSignupForAccess(signup, canViewSensitiveDocs) : null;
}

const executeUpdateSignupStatus = withBeheerAction<
    { signupId: number; status: string },
    UpdateTripSignupStatusInput,
    { success: true } | { success: false; error: string }
>({
    actionName: 'beheer-reis-signups.updateSignupStatus',
    feature: 'reis',
    schema: updateTripSignupStatusSchema,
    validationErrorMessage: 'Ongeldige status of aanmelding.',
    fallbackErrorMessage: 'Update mislukt',
    audit: { action: 'reis.signup.status_updated' },
    handler: async ({ signupId, status }, ctx) => {
        const signup = await fetchTripSignupByIdDb(signupId);
        if (!signup) return { success: false, error: 'Aanmelding niet gevonden' };

        const oldStatus = signup.status;
        const success = await updateTripSignupDb(signupId, { status });
        if (!success) throw new Error('Database update mislukt');

        const signupLabel = `${signup.first_name || ''} ${signup.last_name || ''}`.trim() || `Aanmelding #${signupId}`;
        ctx.setAudit({
            resource: { type: 'trip_signup', id: String(signupId), label: signupLabel },
            before: { status: oldStatus },
            after: { status },
            metadata: { trip_id: signup.trip_id },
        });

        if (status === 'confirmed' && oldStatus !== 'confirmed' && signup.email) {
            const mailUrl = process.env.MAIL_SERVICE_URL?.trim();
            const token = process.env.INTERNAL_SERVICE_TOKEN?.replace(/^"|"$/g, '').trim();
            const siteUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim();
            const isGuest = !signup.directus_relations;

            if (mailUrl && token && siteUrl && (!isGuest || signup.access_token)) {
                const trip = signup.trip_id ? await fetchTripByIdDb(signup.trip_id) : null;
                const tripName = trip?.name;
                const dashboardUrl = isGuest
                    ? `${siteUrl}/reis/betalen/aanbetaling?id=${signupId}&t=${encodeURIComponent(signup.access_token ?? '')}`
                    : `${siteUrl}/reis`;

                fetch(`${mailUrl}/api/mail/send`, {
                    method: 'POST',
                    headers: {
                        Authorization: `Bearer ${token}`,
                        'Content-Type': 'application/json',
                    },
                    body: JSON.stringify({
                        to: signup.email,
                        templateId: 'trip_status_update',
                        data: {
                            firstName: signup.first_name,
                            tripName,
                            isWaitlistPromotion: oldStatus === 'waitlist',
                            dashboardUrl,
                            isGuest,
                        },
                    }),
                }).catch((error) => {
                    safeConsoleError(
                        `[beheer-reis-signups.actions.ts][updateSignupStatus] Failed to send status update email for trip ${signup.trip_id} signup ${signupId}:`,
                        error
                    );
                });
            } else {
                safeConsoleError(
                    `[beheer-reis-signups.actions.ts][updateSignupStatus] Skipping status email for signup ${signupId}: missing mail config or guest token`
                );
            }
        }

        revalidateTag('reis-status', 'max');
        revalidatePath('/beheer/reis');
        revalidatePath('/beheer/reis/indeling');
        revalidatePath('/reis');

        return { success: true };
    },
});

export async function updateSignupStatus(
    signupId: number,
    status: string
): Promise<{ success: true } | { success: false; error: string }> {
    return executeUpdateSignupStatus({ signupId, status });
}

const executeDeleteTripSignup = withBeheerAction<
    number,
    number,
    { success: true } | { success: false; error: string }
>({
    actionName: 'beheer-reis-signups.deleteTripSignup',
    feature: 'reis',
    fallbackErrorMessage: 'Verwijderen mislukt',
    audit: { action: 'reis.signup.deleted' },
    handler: async (signupId, ctx) => {
        const existing = await fetchTripSignupByIdDb(signupId);
        const success = await deleteTripSignupDb(signupId);
        if (!success) throw new Error('Database delete mislukt');

        const signupLabel = existing
            ? `${existing.first_name || ''} ${existing.last_name || ''}`.trim() || `Aanmelding #${signupId}`
            : `Aanmelding #${signupId}`;
        ctx.setAudit({
            resource: { type: 'trip_signup', id: String(signupId), label: signupLabel },
            before: existing
                ? {
                    status: existing.status,
                    role: existing.role,
                    trip_id: existing.trip_id,
                    deposit_paid: existing.deposit_paid,
                    full_payment_paid: existing.full_payment_paid,
                }
                : undefined,
        });

        revalidateTag('reis-status', 'max');
        revalidatePath('/beheer/reis');
        revalidatePath('/beheer/reis/indeling');
        revalidatePath('/reis');

        return { success: true };
    },
});

export async function deleteTripSignup(
    signupId: number
): Promise<{ success: true } | { success: false; error: string }> {
    return executeDeleteTripSignup(signupId);
}

type UpdateTripSignupResult =
    | { success: true }
    | {
        success: false;
        error: string;
        fieldErrors?: ActionFieldErrors;
        initialData?: Record<string, FormDataEntryValue>;
    };

const executeUpdateTripSignup = withBeheerAction<FormData, FormData, UpdateTripSignupResult>({
    actionName: 'beheer-reis-signups.updateTripSignup',
    feature: 'reis',
    fallbackErrorMessage: 'Update mislukt',
    audit: { action: 'reis.signup.updated' },
    handler: async (formData, ctx) => {
        const id = parseInt(formData.get('id') as string);
        if (!id) {
            return { success: false, error: 'Geen ID gevonden voor update' };
        }

        const rawData = Object.fromEntries(formData.entries());
        const canEditSensitiveDocs = canExportFeature(ctx.user.committees, 'reis');
        const rawDocEntry = formData.get('document_number');
        const rawDocNumber = typeof rawDocEntry === 'string' ? rawDocEntry.trim() : '';
        const willingToDrive = parseOptionalFormBoolean(rawData, 'willing_to_drive');
        const depositPaid = parseOptionalFormBoolean(rawData, 'deposit_paid');
        const fullPaymentPaid = parseOptionalFormBoolean(rawData, 'full_payment_paid');
        const extraLuggage = parseOptionalFormBoolean(rawData, 'extra_luggage');

        const data = {
            ...(formData.has('first_name') ? { first_name: rawData.first_name as string } : {}),
            ...(formData.has('last_name') ? { last_name: rawData.last_name as string } : {}),
            ...(formData.has('email') ? { email: rawData.email as string } : {}),
            ...(formData.has('phone_number') ? { phone_number: rawData.phone_number as string } : {}),
            ...(willingToDrive !== undefined ? { willing_to_drive: willingToDrive } : {}),
            ...(depositPaid !== undefined ? { deposit_paid: depositPaid } : {}),
            ...(fullPaymentPaid !== undefined ? { full_payment_paid: fullPaymentPaid } : {}),
            ...(extraLuggage !== undefined ? { extra_luggage: extraLuggage } : {}),
            ...(formData.has('date_of_birth')
                ? { date_of_birth: normalizeDate(rawData.date_of_birth as string) }
                : {}),
            ...(formData.has('id_document')
                ? { id_document: (rawData.id_document as string) || null }
                : {}),
            ...(formData.has('document_expiry_date')
                ? { document_expiry_date: normalizeDate(rawData.document_expiry_date as string) }
                : {}),
            ...(formData.has('status') ? { status: rawData.status as string } : {}),
            ...(formData.has('role') ? { role: rawData.role as string } : {}),
            ...(formData.has('allergies') ? { allergies: rawData.allergies as string } : {}),
            ...(formData.has('special_notes') ? { special_notes: rawData.special_notes as string } : {}),
            ...(canEditSensitiveDocs && formData.has('document_number')
                ? { document_number: rawDocNumber === '' ? null : rawDocNumber }
                : {}),
        };

        const validated = tripSignupSchema.partial().safeParse(data);
        if (!validated.success) {
            return {
                success: false,
                error: 'Sommige velden zijn niet correct ingevuld. Controleer het formulier.',
                fieldErrors: z.flattenError(validated.error).fieldErrors,
                initialData: rawData,
            };
        }

        const updatePayload = canEditSensitiveDocs
            ? validated.data
            : (({ document_number: _omitted, ...rest }) => rest)(validated.data);

        const existing = await fetchTripSignupByIdDb(id);
        const success = await updateTripSignupDb(id, updatePayload);
        if (!success) throw new Error('Database update mislukt');

        const firstName = validated.data.first_name ?? existing?.first_name ?? '';
        const lastName = validated.data.last_name ?? existing?.last_name ?? '';
        const signupLabel = `${firstName} ${lastName}`.trim() || `Aanmelding #${id}`;
        ctx.setAudit({
            resource: { type: 'trip_signup', id: String(id), label: signupLabel },
            before: existing
                ? {
                    willing_to_drive: existing.willing_to_drive,
                    deposit_paid: existing.deposit_paid,
                    full_payment_paid: existing.full_payment_paid,
                    status: existing.status,
                    role: existing.role,
                }
                : undefined,
            after: {
                willing_to_drive: validated.data.willing_to_drive,
                deposit_paid: validated.data.deposit_paid,
                full_payment_paid: validated.data.full_payment_paid,
                status: validated.data.status,
                role: validated.data.role,
            },
            metadata: {
                trip_id: existing?.trip_id ?? null,
                updated_fields: Object.keys(validated.data),
            },
        });

        revalidateTag('reis-status', 'max');
        revalidatePath('/beheer/reis');
        revalidatePath('/beheer/reis/indeling');
        revalidatePath(`/beheer/reis/deelnemer/${id}`);
        revalidatePath('/reis');

        return { success: true };
    },
});

export async function updateTripSignup(
    _prevState: unknown,
    formData: FormData
): Promise<UpdateTripSignupResult> {
    return executeUpdateTripSignup(formData);
}

export async function getSignupActivities(signupId: number): Promise<TripSignupActivity[]> {
    await requireBeheerFeature('reis');
    return fetchSelectedSignupActivitiesDb(signupId);
}

const executeUpdateSignupActivities = withBeheerAction<
    { signupId: number; activityIds: number[] },
    UpdateTripSignupActivitiesInput,
    { success: true } | { success: false; error: string }
>({
    actionName: 'beheer-reis-signups.updateSignupActivities',
    feature: 'reis',
    schema: updateTripSignupActivitiesSchema,
    validationErrorMessage: 'Ongeldige aanmelding of activiteiten.',
    fallbackErrorMessage: 'Interne serverfout',
    audit: { action: 'reis.signup.activities_updated' },
    handler: async ({ signupId, activityIds }, ctx) => {
        const existingSignup = await fetchTripSignupByIdDb(signupId);
        if (!existingSignup || !existingSignup.trip_id) {
            return { success: false, error: 'Aanmelding niet gevonden.' };
        }

        const uniqueActivityIds = Array.from(new Set(activityIds));
        if (uniqueActivityIds.length > 0) {
            const validActivities = await db
                .select({ id: schema.trip_activities.id })
                .from(schema.trip_activities)
                .where(
                    and(
                        eq(schema.trip_activities.trip_id, existingSignup.trip_id),
                        inArray(schema.trip_activities.id, uniqueActivityIds)
                    )
                );

            if (validActivities.length !== uniqueActivityIds.length) {
                return {
                    success: false,
                    error: 'Een of meer gekozen activiteiten horen niet bij deze reis.',
                };
            }
        }

        const current = await fetchSelectedSignupActivitiesDb(signupId);
        const currentActivityIds = current.map((a) => Number(a.trip_activity_id)).filter(Boolean);
        const toDeleteIds = current
            .filter((a) => a.trip_activity_id && !uniqueActivityIds.includes(Number(a.trip_activity_id)))
            .map((a) => a.id)
            .filter((id): id is number => typeof id === 'number');
        const toAddIds = uniqueActivityIds.filter((id) => !currentActivityIds.includes(id));

        await db.transaction(async (tx) => {
            if (toDeleteIds.length > 0) {
                await tx
                    .delete(schema.trip_signup_activities)
                    .where(inArray(schema.trip_signup_activities.id, toDeleteIds));
            }

            if (toAddIds.length > 0) {
                await tx.insert(schema.trip_signup_activities).values(
                    toAddIds.map((activityId) => ({
                        trip_signup_id: signupId,
                        trip_activity_id: activityId,
                    }))
                );
            }
        });

        const signupLabel =
            `${existingSignup.first_name || ''} ${existingSignup.last_name || ''}`.trim() || `Aanmelding #${signupId}`;
        ctx.setAudit({
            resource: { type: 'trip_signup', id: String(signupId), label: signupLabel },
            before: { activity_ids: currentActivityIds },
            after: { activity_ids: uniqueActivityIds },
            metadata: { trip_id: existingSignup.trip_id },
        });

        revalidatePath('/beheer/reis');
        revalidatePath(`/beheer/reis/deelnemer/${signupId}`);
        return { success: true };
    },
});

export async function updateSignupActivities(
    signupId: number,
    activityIds: number[]
): Promise<{ success: true } | { success: false; error: string }> {
    return executeUpdateSignupActivities({ signupId, activityIds });
}

export async function getTripSignupActivitiesAction(tripId: number): Promise<EnrichedTripSignupActivity[]> {
    await requireBeheerFeature('reis');
    try {
        return await fetchTripSignupActivitiesDb(tripId);
    } catch (error) {
        safeConsoleError(
            `[beheer-reis-signups.actions.ts][getTripSignupActivitiesAction] Failed to fetch activities for trip ${tripId}:`,
            error
        );
        throw new Error('Kon reisactiviteiten niet ophalen uit de database.');
    }
}

const exportTripSignupsSchema = z.object({
    tripId: z.coerce.number().int().positive(),
    searchQuery: z.string().max(200).optional().default(''),
    statusFilter: z.string().max(50).optional().default('all'),
    roleFilter: z.string().max(50).optional().default('all'),
});

type ExportTripSignupsInput = z.input<typeof exportTripSignupsSchema>;
type ExportTripSignupsParsed = z.output<typeof exportTripSignupsSchema>;

const executeExportTripSignupsCsv = withBeheerAction<
    ExportTripSignupsInput,
    ExportTripSignupsParsed,
    CsvExportResult | ActionFailureResult
>({
    actionName: 'beheer-reis-signups.exportTripSignupsCsvAction',
    feature: 'reis',
    requireLeader: true,
    leaderErrorMessage: 'Alleen de reisleiding, bestuur of ICT mogen reisgegevens exporteren.',
    schema: exportTripSignupsSchema,
    validationErrorMessage: 'Ongeldige exportparameters.',
    fallbackErrorMessage: 'Exporteren van reisaanmeldingen mislukt.',
    audit: { action: 'reis.export.downloaded' },
    handler: async ({ tripId, searchQuery, statusFilter, roleFilter }, ctx) => {
        if (!canExportFeature(ctx.user.committees, 'reis')) {
            return { success: false, error: 'Alleen de reisleiding, bestuur of ICT mogen reisgegevens exporteren.' };
        }

        const [trip, signups, allSignupSelections, tripGroups] = await Promise.all([
            fetchTripByIdDb(tripId),
            fetchAllTripSignupsDb(tripId),
            fetchTripSignupActivitiesDb(tripId),
            fetchTripGroupsDb(tripId),
        ]);

        if (!trip) {
            return { success: false, error: 'Reis niet gevonden.' };
        }

        const queryLower = searchQuery.trim().toLowerCase();
        const filtered = signups
            .filter((signup) => {
                if (statusFilter !== 'all' && signup.status !== statusFilter) return false;
                if (roleFilter === 'crew' && signup.role !== 'crew') return false;
                if (roleFilter === 'participant' && signup.role === 'crew') return false;
                if (roleFilter === 'driver' && !signup.willing_to_drive) return false;
                if (!queryLower) return true;

                const fullName = `${signup.first_name} ${signup.last_name}`.toLowerCase();
                return (
                    fullName.includes(queryLower) ||
                    (signup.email || '').toLowerCase().includes(queryLower) ||
                    (signup.phone_number || '').toLowerCase().includes(queryLower)
                );
            })
            .sort((a, b) => b.id - a.id);

        const activitiesMap = groupActivitiesBySignup(filtered, allSignupSelections);
        const { csv, rowCount } = buildReisSignupsCsv(filtered, activitiesMap, tripGroups);
        const date = new Date().toISOString().split('T')[0];
        const filename = `reis-aanmeldingen-${trip.name || 'export'}-${date}.csv`;

        ctx.setAudit({
            resource: { type: 'trip', id: String(tripId), label: trip.name || `Reis #${tripId}` },
            metadata: { export_type: 'signups', trip_id: tripId, row_count: rowCount },
        });

        return { success: true, csv, filename, rowCount };
    },
});

export async function exportTripSignupsCsvAction(
    input: ExportTripSignupsInput
): Promise<CsvExportResult | ActionFailureResult> {
    return executeExportTripSignupsCsv(input);
}

const exportTripGroupingSchema = z.object({
    tripId: z.coerce.number().int().positive(),
});

const executeExportTripGroupingCsv = withBeheerAction<
    { tripId: number },
    { tripId: number },
    CsvExportResult | ActionFailureResult
>({
    actionName: 'beheer-reis-signups.exportTripGroupingCsvAction',
    feature: 'reis',
    requireLeader: true,
    leaderErrorMessage: 'Alleen de reisleiding, bestuur of ICT mogen de reisindeling exporteren.',
    schema: exportTripGroupingSchema,
    validationErrorMessage: 'Ongeldige reis-ID.',
    fallbackErrorMessage: 'Exporteren van reisindeling mislukt.',
    audit: { action: 'reis.export.downloaded' },
    handler: async ({ tripId }, ctx) => {
        if (!canExportFeature(ctx.user.committees, 'reis')) {
            return { success: false, error: 'Alleen de reisleiding, bestuur of ICT mogen de reisindeling exporteren.' };
        }

        const [trip, signups, groups] = await Promise.all([
            fetchTripByIdDb(tripId),
            fetchAllTripSignupsDb(tripId),
            fetchTripGroupsDb(tripId),
        ]);

        if (!trip) {
            return { success: false, error: 'Reis niet gevonden.' };
        }

        const { csv, rowCount } = buildTripGroupingCsv(groups, signups, trip);
        const date = new Date().toISOString().split('T')[0];
        const filename = `reis-indeling-${trip.name || 'export'}-${date}.csv`;

        ctx.setAudit({
            resource: { type: 'trip', id: String(tripId), label: trip.name || `Reis #${tripId}` },
            metadata: { export_type: 'grouping', trip_id: tripId, row_count: rowCount },
        });

        return { success: true, csv, filename, rowCount };
    },
});

export async function exportTripGroupingCsvAction(
    tripId: number
): Promise<CsvExportResult | ActionFailureResult> {
    return executeExportTripGroupingCsv({ tripId });
}
