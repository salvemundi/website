'use server';

import { db, schema } from '@salvemundi/db';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { withBeheerAction, type ActionFailureResult } from '@/server/actions/action-wrapper';
import { verifyActivityBOLA } from '@/server/actions/events/activiteiten/activiteiten-write.actions';
import { isSignupScopedToEvent } from '@/server/internal/activiteiten/activity-bola.utils';
import {
    getActivityByIdInternal,
    getActivitySignupsInternal,
} from '@/server/queries/activiteiten/beheer-activiteiten.queries';
import { canExportFeature } from '@/shared/lib/permissions';
import { serializeCsvObjects, type CsvExportResult } from '@/shared/lib/utils/csv';
import {
    deleteEventSignupDb,
    updateEventSignupDb,
    fetchEventSignupByIdDb,
    fetchEventSignupByTokenDb,
} from '@/server/internal/activiteiten/activiteiten-db.utils';
import {
    generateActivityQrToken,
    performScanEventTicket,
    performToggleCheckIn,
    type ScanEventTicketResult,
    type ToggleCheckInResult,
} from '@/server/internal/activiteiten/activiteiten-checkin';
import { safeConsoleError } from '@/server/utils/logger';
import {
    createManualSignupSchema,
    deleteSignupSchema,
    toggleCheckInSchema,
    type UserBasic,
} from '@salvemundi/validations';
import { revalidatePath, revalidateTag } from 'next/cache';

async function sendCancellationEmail(email: string, eventName: string, organizerEmail: string): Promise<void> {
    const mailUrl = process.env.MAIL_SERVICE_URL;
    const token = process.env.INTERNAL_SERVICE_TOKEN?.replace(/^"|"$/g, '').trim();

    if (!mailUrl || !token || !email) return;
    try {
        await fetch(`${mailUrl}/api/mail/send`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
                to: email,
                templateId: 'event_cancellation',
                data: {
                    eventName,
                    organizerEmail,
                },
            }),
        });
    } catch (error) {
        const typedError = error instanceof Error ? error : new Error(String(error));
        safeConsoleError('[aanmeldingen.actions.ts][sendCancellationEmail] ', `Fout opgetreden: ${typedError.message}`);
    }
}

const executeDeleteSignup = withBeheerAction({
    actionName: 'beheer-activiteiten-signups.deleteSignupAction',
    feature: 'activiteiten',
    schema: deleteSignupSchema,
    validationErrorMessage: 'Ongeldige invoer',
    fallbackErrorMessage: 'Deletion failed',
    audit: {
        action: 'activiteiten.signup.deleted',
        failureAction: 'activiteiten.signup.delete_failed',
    },
    handler: async ({ signupId, eventId, participantEmail, eventName }, ctx): Promise<{ success: boolean; error?: string }> => {
        const numericEventId = Number(eventId);
        try {
            await verifyActivityBOLA(numericEventId);
        } catch (error) {
            return { success: false, error: error instanceof Error ? error.message : 'Unauthorized' };
        }

        const existing = await fetchEventSignupByIdDb(signupId).catch(() => null);
        if (!isSignupScopedToEvent(existing, numericEventId)) {
            return { success: false, error: 'Aanmelding hoort niet bij deze activiteit.' };
        }

        const signupLabel = existing?.participant_name || `Aanmelding #${signupId}`;
        const resolvedEventName = eventName ?? existing?.event?.name;

        ctx.setAudit({
            resource: { type: 'event_signup', id: String(signupId), label: signupLabel },
            before: existing
                ? {
                    payment_status: existing.payment_status,
                    event_id: existing.event_id,
                }
                : {
                    event_id: numericEventId,
                    event_name: eventName,
                },
            metadata: { event_id: numericEventId, event_name: resolvedEventName },
        });

        const success = await deleteEventSignupDb(signupId);
        if (!success) throw new Error('Deletion from database failed');

        try {
            await db
                .delete(schema.event_signups)
                .where(
                    and(
                        eq(schema.event_signups.id, signupId),
                        eq(schema.event_signups.event_id, numericEventId)
                    )
                );
        } catch (error) {
            safeConsoleError('[beheer-activiteiten-signups.actions.ts][deleteSignupAction] DB delete failed:', error);
            return { success: false, error: 'CMS Synchronisatie mislukt. Aanmelding niet verwijderd.' };
        }

        if (participantEmail && eventName) {
            let organizerEmail = 'info@salvemundi.nl';
            try {
                const eventRecord = await db.query.events.findFirst({
                    where: eq(schema.events.id, Number(eventId)),
                    with: { committee: true },
                });

                if (eventRecord?.contact && eventRecord.contact.includes('@')) {
                    organizerEmail = eventRecord.contact;
                } else if (eventRecord?.committee?.name) {
                    const { buildCommitteeEmail } = await import('@/shared/lib/activity-utils');
                    const cEmail = buildCommitteeEmail(eventRecord.committee.name);
                    if (cEmail) organizerEmail = cEmail;
                }
            } catch {
                // Ignore and use fallback
            }

            await sendCancellationEmail(participantEmail, eventName, organizerEmail);
        }

        revalidateTag(`event_signups_${eventId}`, 'max');
        revalidatePath(`/beheer/activiteiten/${eventId}/aanmeldingen`);
        revalidatePath('/beheer/activiteiten');
        return { success: true };
    },
});

export async function deleteSignupAction(
    signupId: number,
    eventId: string | number,
    participantEmail?: string,
    eventName?: string
): Promise<{ success: boolean; error?: string }> {
    return executeDeleteSignup({ signupId, eventId, participantEmail, eventName });
}

const executeSearchMembers = withBeheerAction<
    string,
    string,
    { success: boolean; data?: UserBasic[]; error?: string }
>({
    actionName: 'beheer-activiteiten-signups.searchMembersAction',
    feature: 'activiteiten',
    fallbackErrorMessage: 'Search failed',
    audit: false,
    handler: async (query) => {
        if (query.length < 2) return { success: true, data: [] };

        const users = await db.query.directus_users.findMany({
            where: (users, { ilike, or }) =>
                or(
                    ilike(users.first_name, `%${query}%`),
                    ilike(users.last_name, `%${query}%`),
                    ilike(users.email, `%${query}%`)
                ),
            limit: 10,
            columns: {
                id: true,
                first_name: true,
                last_name: true,
                email: true,
                avatar: true,
                membership_status: true,
            },
        });
        return { success: true, data: users as UserBasic[] };
    },
});

export async function searchMembersAction(
    query: string
): Promise<{ success: boolean; data?: UserBasic[]; error?: string }> {
    return executeSearchMembers(query);
}

const executeCreateManualSignup = withBeheerAction({
    actionName: 'beheer-activiteiten-signups.createManualSignupAction',
    feature: 'activiteiten',
    schema: createManualSignupSchema,
    validationErrorMessage: 'Ongeldige invoer',
    fallbackErrorMessage: 'Failed to save signup.',
    audit: {
        action: 'activiteiten.signup.manual_created',
        failureAction: 'activiteiten.signup.create_failed',
    },
    handler: async ({ eventId, eventName, signupType, guestData, memberData }, ctx): Promise<{ success: boolean; error?: string }> => {
        try {
            const user = await verifyActivityBOLA(eventId);
            const { checkRateLimit } = await import('@/server/utils/ratelimit');
            const rateLimitResult = await checkRateLimit(
                `manual-signup:${user.id}`,
                20,
                60,
                'Te veel aanmeldingen achter elkaar. Wacht even.'
            );
            if (!rateLimitResult.success) return rateLimitResult;
        } catch (error) {
            return { success: false, error: error instanceof Error ? error.message : 'Unauthorized' };
        }

        ctx.setAudit({
            resource: { type: 'event', id: String(eventId), label: eventName },
            metadata: { event_id: eventId, event_name: eventName, signup_type: signupType },
        });

        const payload = {
            event_id: eventId,
            payment_status: 'paid',
            qr_token: generateActivityQrToken(eventId),
            directus_relations: signupType === 'member' && memberData ? memberData.id : null,
            participant_name:
                signupType === 'member' && memberData
                    ? `${memberData.first_name} ${memberData.last_name || ''}`.trim()
                    : guestData?.name || '',
            participant_email: signupType === 'member' && memberData ? memberData.email : guestData?.email || '',
            participant_phone: signupType === 'guest' ? guestData?.phone || null : null,
            is_member: signupType === 'member',
        };

        try {
            const inserted = await db.insert(schema.event_signups).values(payload).returning({
                id: schema.event_signups.id,
            });

            if (inserted.length === 0 || !inserted[0]) {
                throw new Error('Geen ID teruggekregen van de database');
            }
            const newItem = inserted[0];

            ctx.setAudit({
                resource: {
                    type: 'event_signup',
                    id: String(newItem.id),
                    label: `${payload.participant_name} (${eventName})`,
                },
                after: {
                    event_id: payload.event_id,
                    payment_status: payload.payment_status,
                    is_member: payload.is_member,
                    user_id: payload.directus_relations,
                },
            });

            revalidateTag(`event_signups_${eventId}`, 'max');
            revalidatePath(`/beheer/activiteiten/${eventId}/aanmeldingen`);
            revalidatePath('/beheer/activiteiten');
            return { success: true };
        } catch (error: unknown) {
            const typedError = error instanceof Error ? error : new Error(String(error));
            if (typedError.message.includes('UNIQUE') || typedError.message.includes('duplicate')) {
                return { success: false, error: 'This person is already signed up.' };
            }
            safeConsoleError(
                '[aanmeldingen.actions.ts][createManualSignupAction] ',
                `Drizzle insert failed: ${typedError.message}`
            );
            return { success: false, error: 'Opslaan in database mislukt.' };
        }
    },
});

export async function createManualSignupAction(
    eventId: number,
    eventName: string,
    signupType: 'member' | 'guest',
    guestData?: { name: string; email: string; phone?: string },
    memberData?: UserBasic
): Promise<{ success: boolean; error?: string }> {
    return executeCreateManualSignup({ eventId, eventName, signupType, guestData, memberData });
}

const executeToggleCheckIn = withBeheerAction({
    actionName: 'beheer-activiteiten-signups.toggleCheckInAction',
    feature: 'activiteiten',
    schema: toggleCheckInSchema,
    validationErrorMessage: 'Ongeldige invoer',
    fallbackErrorMessage: 'Check-in status kon niet worden bijgewerkt.',
    audit: {
        action: ({ checkedIn }) => (checkedIn ? 'activiteiten.signup.checked_in' : 'activiteiten.signup.checked_out'),
        failureAction: 'activiteiten.signup.checkin_rollback',
    },
    handler: async ({ signupId, eventId, checkedIn }, ctx): Promise<ToggleCheckInResult> => {
        return performToggleCheckIn(
            { signupId, eventId, checkedIn },
            {
                verifyBola: async (id) => {
                    await verifyActivityBOLA(id);
                },
                findSignupById: (id) => fetchEventSignupByIdDb(id),
                updateSignupCheckIn: (id, evId, payload) => updateEventSignupDb(id, payload, evId),
                revalidate: revalidateActivityAttendance,
                setAudit: (data) => ctx.setAudit(data),
            }
        );
    },
});

export async function toggleCheckInAction(
    signupId: number,
    eventId: number,
    checkedIn: boolean
): Promise<ToggleCheckInResult> {
    return executeToggleCheckIn({ signupId, eventId, checkedIn });
}

const scanActivityTicketSchema = z.object({
    eventId: z.number().int().positive(),
    token: z.string().max(500),
});

function revalidateActivityAttendance(eventId: number): void {
    revalidateTag(`event_signups_${eventId}`, 'max');
    revalidatePath(`/beheer/activiteiten/${eventId}/aanmeldingen`);
    revalidatePath(`/beheer/activiteiten/${eventId}/aanwezigheid`);
    revalidatePath(`/beheer/activiteiten/${eventId}/scanner`);
    revalidatePath('/beheer/activiteiten');
}

const executeScanActivityTicket = withBeheerAction({
    actionName: 'beheer-activiteiten-signups.scanActivityTicketAction',
    feature: 'activiteiten',
    schema: scanActivityTicketSchema,
    validationErrorMessage: 'Ongeldige QR-code.',
    fallbackErrorMessage: 'Scannen mislukt. Probeer opnieuw.',
    audit: {
        action: 'activiteiten.signup.scanned',
    },
    handler: async ({ eventId, token }, ctx): Promise<ScanEventTicketResult> => {
        return performScanEventTicket(
            { eventId, token },
            {
                verifyBola: async (id) => {
                    await verifyActivityBOLA(id);
                },
                scanInTransaction: async (evId, trimmedToken, nowIso) => {
                    return db.transaction(async (tx) => {
                        const rows = await tx
                            .select({
                                id: schema.event_signups.id,
                                event_id: schema.event_signups.event_id,
                                participant_name: schema.event_signups.participant_name,
                                participant_email: schema.event_signups.participant_email,
                                payment_status: schema.event_signups.payment_status,
                                checked_in: schema.event_signups.checked_in,
                                checked_in_at: schema.event_signups.checked_in_at,
                                qr_token: schema.event_signups.qr_token,
                            })
                            .from(schema.event_signups)
                            .where(
                                and(
                                    eq(schema.event_signups.event_id, evId),
                                    eq(schema.event_signups.qr_token, trimmedToken)
                                )
                            )
                            .for('update')
                            .limit(1);

                        const row = rows.at(0);
                        if (!row) return { outcome: 'not_found' };
                        if (row.payment_status !== 'paid') return { outcome: 'unpaid', row };
                        if (row.checked_in) return { outcome: 'already_checked_in', row };

                        await tx
                            .update(schema.event_signups)
                            .set({ checked_in: true, checked_in_at: nowIso })
                            .where(
                                and(
                                    eq(schema.event_signups.event_id, evId),
                                    eq(schema.event_signups.id, row.id)
                                )
                            );

                        return { outcome: 'checked_in', row };
                    });
                },
                revalidate: revalidateActivityAttendance,
                setAudit: (data) => ctx.setAudit(data),
            }
        );
    },
});

export async function scanActivityTicketAction(
    eventId: number,
    token: string
): Promise<ScanEventTicketResult> {
    return executeScanActivityTicket({ eventId, token });
}

type SignupByTokenRow = Awaited<ReturnType<typeof fetchEventSignupByTokenDb>>;

const executeFindSignupByToken = withBeheerAction<
    string,
    string,
    { success: boolean; data?: NonNullable<SignupByTokenRow>; error?: string }
>({
    actionName: 'beheer-activiteiten-signups.findSignupByTokenAction',
    feature: 'activiteiten',
    fallbackErrorMessage: 'Lookup failed',
    audit: false,
    handler: async (token) => {
        if (!token || typeof token !== 'string') {
            return { success: false, error: 'Ongeldige token' };
        }

        const signup = await fetchEventSignupByTokenDb(token);
        if (!signup) return { success: false, error: 'Aanmelding niet gevonden' };

        try {
            await verifyActivityBOLA(Number(signup.event_id));
        } catch (error) {
            return { success: false, error: error instanceof Error ? error.message : 'Geen toegang' };
        }

        return { success: true, data: signup };
    },
});

export async function findSignupByTokenAction(
    token: string
): Promise<{ success: boolean; data?: NonNullable<SignupByTokenRow>; error?: string }> {
    return executeFindSignupByToken(token);
}

const exportActivitySignupsSchema = z.object({
    eventId: z.coerce.number().int().positive(),
    paymentFilter: z.enum(['all', 'paid', 'open']).optional().default('all'),
    membershipFilter: z.enum(['all', 'member', 'guest']).optional().default('all'),
    searchQuery: z.string().max(200).optional().default(''),
});

type ExportActivitySignupsInput = z.input<typeof exportActivitySignupsSchema>;
type ExportActivitySignupsParsed = z.output<typeof exportActivitySignupsSchema>;

const executeExportActivitySignupsCsv = withBeheerAction<
    ExportActivitySignupsInput,
    ExportActivitySignupsParsed,
    CsvExportResult | ActionFailureResult
>({
    actionName: 'beheer-activiteiten-signups.exportActivitySignupsCsvAction',
    feature: 'activiteiten',
    requireLeader: true,
    leaderErrorMessage: 'Alleen commissieleiders van de eigen commissie en het beheer mogen aanmeldingen exporteren.',
    schema: exportActivitySignupsSchema,
    validationErrorMessage: 'Ongeldige exportparameters.',
    fallbackErrorMessage: 'Exporteren van aanmeldingen mislukt.',
    audit: { action: 'activiteiten.export.downloaded' },
    handler: async ({ eventId, paymentFilter, membershipFilter, searchQuery }, ctx) => {
        try {
            await verifyActivityBOLA(eventId, { requireLeader: true });
        } catch (error) {
            return { success: false, error: error instanceof Error ? error.message : 'Geen toegang.' };
        }

        const eventData = await getActivityByIdInternal(String(eventId));
        if (!eventData) {
            return { success: false, error: 'Activiteit niet gevonden.' };
        }

        if (
            !canExportFeature(ctx.user.committees, 'activiteiten', {
                resourceCommitteeId: eventData.committee_id,
            })
        ) {
            return {
                success: false,
                error: 'Alleen commissieleiders van de eigen commissie en het beheer mogen aanmeldingen exporteren.',
            };
        }

        const dbSignups = await getActivitySignupsInternal(String(eventId));

        type InternalSignupRow = (typeof dbSignups)[number];
        const resolveName = (s: InternalSignupRow): string => {
            if (s.directus_relations && typeof s.directus_relations === 'object') {
                const rel = s.directus_relations as { first_name?: string; last_name?: string };
                const full = `${rel.first_name ?? ''} ${rel.last_name ?? ''}`.trim();
                if (full) return full;
            }
            return s.participant_name || 'Onbekend';
        };
        const resolveEmail = (s: InternalSignupRow): string => {
            if (s.directus_relations && typeof s.directus_relations === 'object') {
                const rel = s.directus_relations as { email?: string };
                if (rel.email) return rel.email;
            }
            return s.participant_email || '-';
        };
        const resolvePhone = (s: InternalSignupRow): string => {
            if (s.directus_relations && typeof s.directus_relations === 'object') {
                const rel = s.directus_relations as { phone_number?: string | null };
                if (rel.phone_number) return rel.phone_number;
            }
            return s.participant_phone || '-';
        };

        const dedupedMap = new Map<string, InternalSignupRow>();
        for (const signup of dbSignups) {
            const relId =
                signup.directus_relations && typeof signup.directus_relations === 'object'
                    ? (signup.directus_relations as { id?: string }).id
                    : undefined;
            const emailKey = resolveEmail(signup).toLowerCase();
            const idKey = relId || emailKey;
            const key = idKey === '-' ? (signup.participant_name || String(signup.id)) : idKey;

            const existing = dedupedMap.get(key);
            if (!existing) {
                dedupedMap.set(key, signup);
            } else if (signup.payment_status === 'paid' && existing.payment_status !== 'paid') {
                dedupedMap.set(key, signup);
            }
        }

        const queryLower = searchQuery.trim().toLowerCase();
        const filtered = Array.from(dedupedMap.values())
            .sort((a, b) => {
                if (a.is_member && !b.is_member) return -1;
                if (!a.is_member && b.is_member) return 1;
                return new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime();
            })
            .filter((signup) => {
                if (paymentFilter !== 'all' && (signup.payment_status || 'open') !== paymentFilter) return false;
                if (membershipFilter === 'member' && !signup.is_member) return false;
                if (membershipFilter === 'guest' && signup.is_member) return false;
                if (!queryLower) return true;
                return (
                    resolveName(signup).toLowerCase().includes(queryLower) ||
                    resolveEmail(signup).toLowerCase().includes(queryLower) ||
                    resolvePhone(signup).toLowerCase().includes(queryLower)
                );
            });

        const rows = filtered.map((signup) => {
            const createdAt = signup.created_at ? new Date(signup.created_at) : null;
            const formattedDate =
                createdAt && !Number.isNaN(createdAt.getTime())
                    ? `${createdAt.getDate().toString().padStart(2, '0')}-${(createdAt.getMonth() + 1).toString().padStart(2, '0')}-${createdAt.getFullYear()} ${createdAt.getHours().toString().padStart(2, '0')}:${createdAt.getMinutes().toString().padStart(2, '0')}`
                    : 'Onbekend';

            return {
                Naam: resolveName(signup),
                Email: resolveEmail(signup),
                Telefoon: resolvePhone(signup),
                Status: signup.payment_status || 'open',
                Bedrag: typeof signup.amount_paid === 'number' ? signup.amount_paid.toFixed(2) : '',
                'Checked In': signup.checked_in ? 'Ja' : 'Nee',
                Inschrijfdatum: formattedDate,
            };
        });

        const sanitizedEventName = (eventData.name || 'Activiteit').replace(/[^a-z0-9]/gi, '_');
        const dateStr = new Date().toISOString().split('T')[0];
        const filename = `Aanmeldingen_${sanitizedEventName}_${dateStr}.csv`;
        const csv = serializeCsvObjects(rows, {
            headers: ['Naam', 'Email', 'Telefoon', 'Status', 'Bedrag', 'Checked In', 'Inschrijfdatum'],
        });

        ctx.setAudit({
            resource: { type: 'event', id: String(eventId), label: eventData.name || `Activiteit #${eventId}` },
            metadata: { event_id: eventId, row_count: rows.length, payment_filter: paymentFilter, membership_filter: membershipFilter },
        });

        return { success: true, csv, filename, rowCount: rows.length };
    },
});

export async function exportActivitySignupsCsvAction(
    input: ExportActivitySignupsInput
): Promise<CsvExportResult | ActionFailureResult> {
    return executeExportActivitySignupsCsv(input);
}
