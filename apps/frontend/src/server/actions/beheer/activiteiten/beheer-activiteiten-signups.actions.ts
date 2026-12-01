'use server';

import { db, schema } from "@salvemundi/db";
import { eq } from "drizzle-orm";
import { enforceFeatureAccess } from "@/server/actions/beheer/beheer-utils.actions";
import { verifyActivityBOLA } from "@/server/actions/events/activiteiten/activiteiten-write.actions";
import { logFrontendAdminAction } from '@/server/utils/audit-logger';
import { deleteEventSignupDb, updateEventSignupDb, fetchEventSignupByIdDb, fetchEventSignupByTokenDb } from "@/server/internal/activiteiten/activiteiten-db.utils";
import { safeConsoleError } from '@/server/utils/logger';
import { createManualSignupSchema, deleteSignupSchema, toggleCheckInSchema, type UserBasic } from "@salvemundi/validations";
import { revalidatePath, revalidateTag } from "next/cache";



async function checkBeheerAccess() {
    try {
        const { user } = await enforceFeatureAccess('activiteiten');
        return { user };
    } catch {
        return null;
    }
}

async function sendCancellationEmail(email: string, eventName: string, organizerEmail: string) {
    const mailUrl = process.env.MAIL_SERVICE_URL;
    const token = process.env.INTERNAL_SERVICE_TOKEN?.replace(/^"|"$/g, '').trim();

    if (!mailUrl || !token || !email) return;
    try {
        await fetch(`${mailUrl}/api/mail/send`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify({
                to: email,
                templateId: 'event_cancellation',
                data: {
                    eventName: eventName,
                    organizerEmail: organizerEmail
                }
            })
        });
    } catch (error) {
        const typedError = error instanceof Error ? error : new Error(String(error));
        safeConsoleError('[aanmeldingen.actions.ts][sendCancellationEmail] ', `Fout opgetreden: ${typedError.message}`);
    }
}

export async function deleteSignupAction(signupId: number, eventId: string | number, participantEmail?: string, eventName?: string) {
    const validated = deleteSignupSchema.safeParse({ signupId, eventId, participantEmail, eventName });
    if (!validated.success) {
        return { success: false, error: "Ongeldige invoer" };
    }
    try {
        await verifyActivityBOLA(Number(eventId));
    } catch (error) {
        return { success: false, error: error instanceof Error ? error.message : "Unauthorized" };
    }

    try {
        const existing = await fetchEventSignupByIdDb(signupId).catch(() => null);
        const signupLabel = existing?.participant_name || `Aanmelding #${signupId}`;
        const resolvedEventName = eventName ?? existing?.event?.name;

        const success = await deleteEventSignupDb(signupId);
        if (!success) throw new Error("Deletion from database failed");

        try {
            await db.delete(schema.event_signups).where(eq(schema.event_signups.id, signupId));
        } catch (error) {
            await logFrontendAdminAction({
                action: 'activiteiten.signup.delete_failed',
                resource: { type: 'event_signup', id: String(signupId), label: signupLabel },
                error,
                metadata: { event_id: Number(eventId), event_name: resolvedEventName },
            });
            return { success: false, error: "CMS Synchronisatie mislukt. Aanmelding niet verwijderd." };
        }

        if (participantEmail && eventName) {
            let organizerEmail = 'info@salvemundi.nl';
            try {
                const eventRecord = await db.query.events.findFirst({
                    where: eq(schema.events.id, Number(eventId)),
                    with: { committee: true }
                });
                
                if (eventRecord?.contact && eventRecord.contact.includes('@')) {
                    organizerEmail = eventRecord.contact;
                } else if (eventRecord?.committee?.name) {
                    const { buildCommitteeEmail } = await import('@/shared/lib/activity-utils');
                    const cEmail = buildCommitteeEmail(eventRecord.committee.name);
                    if (cEmail) organizerEmail = cEmail;
                }
            } catch (_err) {
                // Ignore and use fallback
            }

            await sendCancellationEmail(participantEmail, eventName, organizerEmail);
        }

        await logFrontendAdminAction({
            action: 'activiteiten.signup.deleted',
            resource: { type: 'event_signup', id: String(signupId), label: signupLabel },
            before: existing
                ? {
                    participant_name: existing.participant_name,
                    participant_email: existing.participant_email,
                    payment_status: existing.payment_status,
                    event_id: existing.event_id,
                }
                : {
                    event_id: Number(eventId),
                    email: participantEmail,
                    event_name: eventName,
                },
            metadata: { event_id: Number(eventId), event_name: resolvedEventName },
        });

        revalidateTag(`event_signups_${eventId}`, 'max');
        revalidatePath(`/beheer/activiteiten/${eventId}/aanmeldingen`);
        revalidatePath('/beheer/activiteiten');
        return { success: true };
    } catch (error) {
        await logFrontendAdminAction({
            action: 'activiteiten.signup.delete_failed',
            resource: { type: 'event_signup', id: String(signupId), label: `Aanmelding #${signupId}` },
            error,
            metadata: { event_id: Number(eventId) },
        });
        return { success: false, error: "Deletion failed" };
    }
}

export async function searchMembersAction(query: string) {
    const session = await checkBeheerAccess();
    if (!session?.user) return { success: false, error: "Unauthorized", data: [] };

    if (query.length < 2) return { success: true, data: [] };

    try {
        const users = await db.query.directus_users.findMany({
            where: (users, { ilike, or }) => or(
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
                membership_status: true
            }
        });
        return { success: true, data: users as UserBasic[] };
    } catch {
        return { success: false, error: "Search failed", data: [] as UserBasic[] };
    }
}

export async function createManualSignupAction(
    eventId: number,
    eventName: string,
    signupType: 'member' | 'guest',
    guestData?: { name: string; email: string; phone?: string },
    memberData?: UserBasic
) {
    const validated = createManualSignupSchema.safeParse({ eventId, eventName, signupType, guestData, memberData });
    if (!validated.success) {
        return { success: false, error: "Ongeldige invoer" };
    }
    try {
        const user = await verifyActivityBOLA(eventId);
        const { checkRateLimit } = await import('@/server/utils/ratelimit');
        const rateLimitResult = await checkRateLimit(`manual-signup:${user.id}`, 20, 60, "Te veel aanmeldingen achter elkaar. Wacht even.");
        if (!rateLimitResult.success) return rateLimitResult;
    } catch (error) {
        return { success: false, error: error instanceof Error ? error.message : "Unauthorized" };
    }

    try {
        const payload = {
            event_id: eventId,
            payment_status: 'paid',
            directus_relations: signupType === 'member' && memberData ? memberData.id : null,
            participant_name: signupType === 'member' && memberData ? `${memberData.first_name} ${memberData.last_name || ''}`.trim() : (guestData?.name || ''),
            participant_email: signupType === 'member' && memberData ? memberData.email : (guestData?.email || ''),
            participant_phone: signupType === 'guest' ? (guestData?.phone || null) : null,
            is_member: signupType === 'member',
        };

        try {
            const inserted = await db.insert(schema.event_signups).values(payload).returning({
                id: schema.event_signups.id
            });

            if (inserted.length === 0 || !inserted[0]) {
                throw new Error('Geen ID teruggekregen van de database');
            }
            const newItem = inserted[0];

            await logFrontendAdminAction({
                action: 'activiteiten.signup.manual_created',
                resource: {
                    type: 'event_signup',
                    id: String(newItem.id),
                    label: `${payload.participant_name} (${eventName})`,
                },
                after: payload,
                metadata: { event_id: eventId, event_name: eventName },
            });

            revalidateTag(`event_signups_${eventId}`, 'max');
            revalidatePath(`/beheer/activiteiten/${eventId}/aanmeldingen`);
            revalidatePath('/beheer/activiteiten');
            return { success: true };
        } catch (error) {
            const typedError = error instanceof Error ? error : new Error(String(error));
            safeConsoleError('[aanmeldingen.actions.ts][createManualSignupAction] ', `Drizzle insert failed: ${typedError.message}`);
            await logFrontendAdminAction({
                action: 'activiteiten.signup.create_failed',
                resource: { type: 'event', id: String(eventId), label: eventName },
                error: typedError,
                errorMessage: typedError.message,
                metadata: { event_id: eventId, payload },
            });
            return { success: false, error: 'Opslaan in database mislukt.' };
        }
    } catch (error: unknown) {
        const errorMessage = error instanceof Error ? error.message : String(error);
        if (errorMessage.includes('UNIQUE') || errorMessage.includes('duplicate')) {
            return { success: false, error: "This person is already signed up." };
        }
        return { success: false, error: "Failed to save signup." };
    }
}

export async function toggleCheckInAction(signupId: number, eventId: number, checkedIn: boolean) {
    const validated = toggleCheckInSchema.safeParse({ signupId, eventId, checkedIn });
    if (!validated.success) {
        return { success: false, error: "Ongeldige invoer" };
    }
    try {
        await verifyActivityBOLA(eventId);
    } catch (error) {
        return { success: false, error: error instanceof Error ? error.message : "Unauthorized" };
    }

    try {
        const existing = await fetchEventSignupByIdDb(signupId).catch(() => null);
        const signupLabel = existing?.participant_name || `Aanmelding #${signupId}`;

        const payload = {
            checked_in: checkedIn,
            checked_in_at: checkedIn ? new Date().toISOString() : null
        };

        const updated = await updateEventSignupDb(signupId, payload);
        if (!updated) throw new Error("Database update mislukt");

        try {
            await db.update(schema.event_signups).set(payload).where(eq(schema.event_signups.id, signupId));
        } catch (error) {
            await updateEventSignupDb(signupId, { checked_in: !checkedIn, checked_in_at: !checkedIn ? new Date().toISOString() : null });
            await logFrontendAdminAction({
                action: 'activiteiten.signup.checkin_rollback',
                resource: { type: 'event_signup', id: String(signupId), label: signupLabel },
                error,
                metadata: { event_id: eventId, action: 'rollback_restore' },
            });
            return { success: false, error: "CMS Synchronisatie mislukt. Check-in status niet bijgewerkt." };
        }

        await logFrontendAdminAction({
            action: checkedIn ? 'activiteiten.signup.checked_in' : 'activiteiten.signup.checked_out',
            resource: { type: 'event_signup', id: String(signupId), label: signupLabel },
            before: { checked_in: !checkedIn },
            after: { checked_in: checkedIn },
            metadata: { event_id: eventId },
        });

        revalidateTag(`event_signups_${eventId}`, 'max');
        return { success: true };
    } catch (error) {
        await logFrontendAdminAction({
            action: 'activiteiten.signup.checkin_rollback',
            resource: { type: 'event_signup', id: String(signupId), label: `Aanmelding #${signupId}` },
            error,
            metadata: { event_id: eventId },
        });
        return { success: false, error: "Failed to update check-in" };
    }
}

export async function findSignupByTokenAction(token: string) {
    if (!token || typeof token !== 'string') {
        return { success: false, error: 'Ongeldige token' };
    }

    const session = await checkBeheerAccess();
    if (!session?.user) return { success: false, error: 'Unauthorized' };

    try {
        const signup = await fetchEventSignupByTokenDb(token);
        if (!signup) return { success: false, error: 'Aanmelding niet gevonden' };

        return { success: true, data: signup };
    } catch (error) {
        return { success: false, error: error instanceof Error ? error.message : 'Lookup failed' };
    }
}