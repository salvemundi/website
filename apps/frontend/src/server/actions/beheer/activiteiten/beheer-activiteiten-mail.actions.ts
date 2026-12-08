'use server';

import { db, schema } from '@salvemundi/db';
import { eq } from 'drizzle-orm';
import { withBeheerAction } from '@/server/actions/action-wrapper';
import { verifyActivityBOLA } from '@/server/actions/events/activiteiten/activiteiten-write.actions';
import { safeConsoleError } from '@/server/utils/logger';

const INTERNAL_SERVICE_TOKEN = process.env.INTERNAL_SERVICE_TOKEN?.replace(/^"|"$/g, '').trim();

async function resolveOrganizerEmail(eventId: number): Promise<string> {
    try {
        const eventRecord = await db.query.events.findFirst({
            where: eq(schema.events.id, eventId),
            with: { committee: true },
        });

        if (eventRecord?.contact && eventRecord.contact.includes('@')) {
            return eventRecord.contact;
        }
        if (eventRecord?.committee?.name) {
            const { buildCommitteeEmail } = await import('@/shared/lib/activity-utils');
            const cEmail = buildCommitteeEmail(eventRecord.committee.name);
            if (cEmail) return cEmail;
        }
    } catch {
        // fall through to default
    }
    return 'info@salvemundi.nl';
}

interface BulkEventEmailInput {
    eventId: number;
    eventName: string;
    recipients: { email: string; name: string }[];
    subject: string;
    message: string;
}

const executeSendBulkEventEmail = withBeheerAction<
    BulkEventEmailInput,
    BulkEventEmailInput,
    { success: boolean; queuedCount?: number; error?: string }
>({
    actionName: 'beheer-activiteiten-mail.sendBulkEventEmail',
    feature: 'activiteiten',
    fallbackErrorMessage: 'Verzenden mislukt',
    audit: {
        action: 'activiteiten.mail.bulk_sent',
        failureAction: 'activiteiten.mail.failed',
    },
    handler: async (data, ctx) => {
        try {
            await verifyActivityBOLA(data.eventId);
        } catch (error) {
            return { success: false, error: error instanceof Error ? error.message : 'Geen toegang' };
        }

        if (!INTERNAL_SERVICE_TOKEN) {
            throw new Error('Missing service token');
        }

        if (data.recipients.length === 0) {
            return { success: false, error: 'Geen ontvangers geselecteerd' };
        }

        ctx.setAudit({
            resource: { type: 'event', id: String(data.eventId), label: data.eventName },
            metadata: {
                event_id: data.eventId,
                recipient_count: data.recipients.length,
                subject: data.subject,
            },
        });

        const mailUrl = process.env.MAIL_SERVICE_URL;
        const organizerEmail = await resolveOrganizerEmail(data.eventId);

        const response = await fetch(`${mailUrl}/api/mail/send-bulk`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${INTERNAL_SERVICE_TOKEN}`,
            },
            body: JSON.stringify({
                to: data.recipients,
                subject: data.subject,
                template: 'event-announcement',
                data: {
                    message: data.message,
                    eventName: data.eventName,
                    eventId: data.eventId,
                    organizerEmail,
                },
            }),
        });

        if (!response.ok) {
            const errorData = (await response.json().catch(() => ({}))) as unknown;
            safeConsoleError('[beheer-activiteiten-mail.actions.ts][sendBulkEventEmail] ', errorData);
            ctx.setAudit({ metadata: { response_status: response.status } });
            return { success: false, error: 'Bulk e-mail verzenden mislukt' };
        }

        const payload = (await response.json().catch(() => ({}))) as { queuedCount?: unknown };
        const queuedCount = typeof payload.queuedCount === 'number' ? payload.queuedCount : data.recipients.length;
        return { success: true, queuedCount };
    },
});

export async function sendBulkEventEmail(
    data: BulkEventEmailInput
): Promise<{ success: boolean; queuedCount?: number; error?: string }> {
    return executeSendBulkEventEmail(data);
}
