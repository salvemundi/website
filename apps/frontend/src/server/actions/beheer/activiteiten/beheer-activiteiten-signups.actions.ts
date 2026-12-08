'use server';

import { db, schema } from '@salvemundi/db';
import { eq } from 'drizzle-orm';
import { withBeheerAction } from '@/server/actions/action-wrapper';
import { verifyActivityBOLA } from '@/server/actions/events/activiteiten/activiteiten-write.actions';
import {
    deleteEventSignupDb,
    updateEventSignupDb,
    fetchEventSignupByIdDb,
    fetchEventSignupByTokenDb,
} from '@/server/internal/activiteiten/activiteiten-db.utils';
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
        try {
            await verifyActivityBOLA(Number(eventId));
        } catch (error) {
            return { success: false, error: error instanceof Error ? error.message : 'Unauthorized' };
        }

        const existing = await fetchEventSignupByIdDb(signupId).catch(() => null);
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
                    event_id: Number(eventId),
                    event_name: eventName,
                },
            metadata: { event_id: Number(eventId), event_name: resolvedEventName },
        });

        const success = await deleteEventSignupDb(signupId);
        if (!success) throw new Error('Deletion from database failed');

        try {
            await db.delete(schema.event_signups).where(eq(schema.event_signups.id, signupId));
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
    fallbackErrorMessage: 'Failed to update check-in',
    audit: {
        action: ({ checkedIn }) => (checkedIn ? 'activiteiten.signup.checked_in' : 'activiteiten.signup.checked_out'),
        failureAction: 'activiteiten.signup.checkin_rollback',
    },
    handler: async ({ signupId, eventId, checkedIn }, ctx): Promise<{ success: boolean; error?: string }> => {
        try {
            await verifyActivityBOLA(eventId);
        } catch (error) {
            return { success: false, error: error instanceof Error ? error.message : 'Unauthorized' };
        }

        const existing = await fetchEventSignupByIdDb(signupId).catch(() => null);
        const signupLabel = existing?.participant_name || `Aanmelding #${signupId}`;

        ctx.setAudit({
            resource: { type: 'event_signup', id: String(signupId), label: signupLabel },
            before: { checked_in: !checkedIn },
            after: { checked_in: checkedIn },
            metadata: { event_id: eventId },
        });

        const payload = {
            checked_in: checkedIn,
            checked_in_at: checkedIn ? new Date().toISOString() : null,
        };

        const updated = await updateEventSignupDb(signupId, payload);
        if (!updated) throw new Error('Database update mislukt');

        try {
            await db.update(schema.event_signups).set(payload).where(eq(schema.event_signups.id, signupId));
        } catch (error) {
            await updateEventSignupDb(signupId, {
                checked_in: !checkedIn,
                checked_in_at: !checkedIn ? new Date().toISOString() : null,
            });
            safeConsoleError('[beheer-activiteiten-signups.actions.ts][toggleCheckInAction] Rollback triggered:', error);
            ctx.setAudit({ metadata: { action: 'rollback_restore' } });
            return { success: false, error: 'CMS Synchronisatie mislukt. Check-in status niet bijgewerkt.' };
        }

        revalidateTag(`event_signups_${eventId}`, 'max');
        return { success: true };
    },
});

export async function toggleCheckInAction(
    signupId: number,
    eventId: number,
    checkedIn: boolean
): Promise<{ success: boolean; error?: string }> {
    return executeToggleCheckIn({ signupId, eventId, checkedIn });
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

        return { success: true, data: signup };
    },
});

export async function findSignupByTokenAction(
    token: string
): Promise<{ success: boolean; data?: NonNullable<SignupByTokenRow>; error?: string }> {
    return executeFindSignupByToken(token);
}
