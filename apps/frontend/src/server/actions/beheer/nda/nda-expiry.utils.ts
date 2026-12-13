import 'server-only';
import { db, schema } from '@salvemundi/db';
import { eq, and, lte, isNull, gte } from 'drizzle-orm';
import { resolveActionOrigin } from '@/server/utils/request-utils';
import { getNdaSettingsInternal } from '@/server/queries/nda/beheer-nda.queries';
import { sendNdaMail } from './nda-mail.utils';

export async function notifySecretaryOfBatch(
    committeeName: string,
    recipients: { name: string; email: string }[],
    committeeId: number
): Promise<void> {
    if (recipients.length === 0) return;
    const settings = await getNdaSettingsInternal();
    if (!settings.secretaryUserId) return;

    const secretaryRows = await db
        .select({ email: schema.directus_users.email })
        .from(schema.directus_users)
        .where(eq(schema.directus_users.id, settings.secretaryUserId))
        .limit(1);
    const secretaryEmail = secretaryRows[0]?.email;
    if (!secretaryEmail) return;

    const siteUrl = await resolveActionOrigin();

    await sendNdaMail(secretaryEmail, 'nda-secretary-batch-sent', {
        committeeName,
        recipientCount: recipients.length,
        recipients,
        beheerUrl: `${siteUrl}/beheer/nda/${committeeId}`,
    });
}

export async function runNdaExpiryCheckInternal(): Promise<{ expiredCount: number; renewalsSent: number }> {
    const today = new Date().toISOString().slice(0, 10);
    const settings = await getNdaSettingsInternal();

    const expiredResult = await db
        .update(schema.nda_signatures)
        .set({ status: 'expired', updated_at: new Date().toISOString() })
        .where(and(eq(schema.nda_signatures.status, 'signed'), lte(schema.nda_signatures.expires_at, today)))
        .returning({ id: schema.nda_signatures.id });

    const reminderThreshold = new Date();
    reminderThreshold.setDate(reminderThreshold.getDate() + settings.reminderDaysBefore);
    const thresholdIso = reminderThreshold.toISOString().slice(0, 10);

    const dueForRenewal = await db
        .select()
        .from(schema.nda_signatures)
        .where(
            and(
                eq(schema.nda_signatures.status, 'signed'),
                gte(schema.nda_signatures.expires_at, today),
                lte(schema.nda_signatures.expires_at, thresholdIso),
                isNull(schema.nda_signatures.reminder_sent_at)
            )
        );

    const byCommittee = new Map<number, typeof dueForRenewal>();
    for (const row of dueForRenewal) {
        const list = byCommittee.get(row.committee_id) ?? [];
        list.push(row);
        byCommittee.set(row.committee_id, list);
    }

    let renewalsSent = 0;

    for (const [committeeId, rows] of byCommittee) {
        const [templateRows, committeeRows] = await Promise.all([
            db
                .select()
                .from(schema.nda_templates)
                .where(and(eq(schema.nda_templates.committee_id, committeeId), eq(schema.nda_templates.status, 'signed')))
                .orderBy(schema.nda_templates.year)
                .limit(1),
            db
                .select({ name: schema.committees.name })
                .from(schema.committees)
                .where(eq(schema.committees.id, committeeId))
                .limit(1),
        ]);

        const committeeName = committeeRows[0]?.name ?? 'de commissie';

        if (templateRows.length === 0) {
            const secretarySettings = await getNdaSettingsInternal();
            if (secretarySettings.secretaryUserId) {
                const secretaryRows = await db
                    .select({ email: schema.directus_users.email })
                    .from(schema.directus_users)
                    .where(eq(schema.directus_users.id, secretarySettings.secretaryUserId))
                    .limit(1);
                if (secretaryRows[0]?.email) {
                    const siteUrl = await resolveActionOrigin();
                    await sendNdaMail(secretaryRows[0].email, 'nda-secretary-missing-template', {
                        committeeName,
                        affectedCount: rows.length,
                        beheerUrl: `${siteUrl}/beheer/nda/${committeeId}`,
                    });
                }
            }
            continue;
        }
        const template = templateRows[0];

        const notified: { name: string; email: string }[] = [];

        for (const row of rows) {
            const memberRows = await db
                .select({
                    email: schema.directus_users.email,
                    firstName: schema.directus_users.first_name,
                    lastName: schema.directus_users.last_name,
                })
                .from(schema.directus_users)
                .where(eq(schema.directus_users.id, row.user_id))
                .limit(1);
            const member = memberRows.at(0);
            if (!member?.email) continue;

            const inserted = await db
                .insert(schema.nda_signatures)
                .values({
                    nda_template_id: template.id,
                    committee_id: committeeId,
                    user_id: row.user_id,
                    status: 'pending',
                    sent_at: new Date().toISOString(),
                })
                .returning({ id: schema.nda_signatures.id });

            const signatureId = inserted[0]?.id;
            if (!signatureId) continue;

            const siteUrl = await resolveActionOrigin();
            const name = `${member.firstName ?? ''} ${member.lastName ?? ''}`.trim();
            const sent = await sendNdaMail(member.email, 'nda-renewal-reminder', {
                name,
                committeeName,
                signUrl: `${siteUrl}/profiel/nda/${signatureId}`,
            });
            if (sent) {
                notified.push({ name, email: member.email });
                renewalsSent++;
            }

            await db
                .update(schema.nda_signatures)
                .set({ reminder_sent_at: new Date().toISOString() })
                .where(eq(schema.nda_signatures.id, row.id));
        }

        await notifySecretaryOfBatch(committeeName, notified, committeeId);
    }

    return { expiredCount: expiredResult.length, renewalsSent };
}
