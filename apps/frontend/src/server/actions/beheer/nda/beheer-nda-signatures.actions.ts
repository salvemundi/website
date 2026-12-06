'use server';

import 'server-only';
import { headers } from 'next/headers';
import { db, schema } from '@salvemundi/db';
import { eq, and, lte, isNull, gte, desc } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';
import { withBeheerAction } from '@/server/actions/action-wrapper';
import { safeConsoleError } from '@/server/utils/logger';
import { sendNdaMail } from './nda-mail.utils';
import { getCommitteeMembersWithUserId, getNdaSettingsInternal } from '@/server/queries/nda/beheer-nda.queries';

async function getSiteUrl(): Promise<string> {
    try {
        const h = await headers();
        const host = h.get('host') || h.get('x-forwarded-host') || 'localhost:3000';
        const proto = h.get('x-forwarded-proto') || 'https';
        return process.env.NEXT_PUBLIC_SITE_URL || `${proto}://${host}`;
    } catch {
        return process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000';
    }
}

function addYears(dateIso: string, years: number): string {
    const date = new Date(dateIso);
    date.setFullYear(date.getFullYear() + years);
    return date.toISOString().slice(0, 10);
}

async function notifySecretaryOfBatch(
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

    const siteUrl = await getSiteUrl();

    await sendNdaMail(secretaryEmail, 'nda-secretary-batch-sent', {
        committeeName,
        recipientCount: recipients.length,
        recipients,
        beheerUrl: `${siteUrl}/beheer/nda/${committeeId}`,
    });
}

type SendNdaToCommitteeResult =
    | { success: true; sentCount: number }
    | { success: false; sentCount?: number; error: string };

const executeSendNdaToCommitteeMembers = withBeheerAction<number, number, SendNdaToCommitteeResult>({
    actionName: 'beheer-nda-signatures.sendNdaToCommitteeMembers',
    feature: 'nda',
    fallbackErrorMessage: 'Versturen van NDA-uitnodigingen mislukt.',
    audit: { action: 'nda.signature.sent' },
    handler: async (templateId, ctx) => {
        const templateRows = await db
            .select()
            .from(schema.nda_templates)
            .where(eq(schema.nda_templates.id, templateId))
            .limit(1);
        if (templateRows.length === 0) {
            return { success: false, sentCount: 0, error: 'Deze NDA is nog niet bevestigd door de secretaris' };
        }
        const template = templateRows[0];
        if (template.status !== 'signed' || !template.document) {
            return { success: false, sentCount: 0, error: 'Deze NDA is nog niet bevestigd door de secretaris' };
        }

        const committeeRows = await db
            .select({ name: schema.committees.name })
            .from(schema.committees)
            .where(eq(schema.committees.id, template.committee_id))
            .limit(1);
        const committeeName = committeeRows[0]?.name ?? 'de commissie';

        const members = await getCommitteeMembersWithUserId(template.committee_id);
        const existingRows = await db
            .select({ user_id: schema.nda_signatures.user_id, status: schema.nda_signatures.status })
            .from(schema.nda_signatures)
            .where(eq(schema.nda_signatures.committee_id, template.committee_id));

        const activeUserIds = new Set(
            existingRows.filter((r) => r.status === 'pending' || r.status === 'signed').map((r) => r.user_id)
        );
        const toSend = members.filter((m) => !activeUserIds.has(m.userId));

        const notified: { name: string; email: string }[] = [];

        for (const member of toSend) {
            try {
                const inserted = await db
                    .insert(schema.nda_signatures)
                    .values({
                        nda_template_id: templateId,
                        committee_id: template.committee_id,
                        user_id: member.userId,
                        status: 'pending',
                        sent_at: new Date().toISOString(),
                    })
                    .returning({ id: schema.nda_signatures.id });

                const signatureId = inserted[0]?.id;
                if (!signatureId) continue;

                const siteUrl = await getSiteUrl();
                const sent = await sendNdaMail(member.email, 'nda-invite', {
                    name: member.displayName,
                    committeeName,
                    signUrl: `${siteUrl}/profiel/nda/${signatureId}`,
                });
                if (sent) notified.push({ name: member.displayName, email: member.email });
            } catch (error) {
                safeConsoleError(
                    `[beheer-nda-signatures.actions.ts][sendNdaToCommitteeMembers] Failed for member ${member.userId}:`,
                    error
                );
            }
        }

        await notifySecretaryOfBatch(committeeName, notified, template.committee_id);

        ctx.setAudit({
            resource: { type: 'nda_template', id: String(templateId), label: `${committeeName} (${template.year})` },
            metadata: {
                committee_id: template.committee_id,
                committee_name: committeeName,
                eligible_count: toSend.length,
                sent_count: notified.length,
            },
        });

        revalidatePath(`/beheer/nda/${template.committee_id}`);
        revalidatePath('/beheer/nda');
        return { success: true, sentCount: notified.length };
    },
});

export async function sendNdaToCommitteeMembers(templateId: number): Promise<SendNdaToCommitteeResult> {
    return executeSendNdaToCommitteeMembers(templateId);
}

const executeResendNdaInvite = withBeheerAction<number, number, { success: boolean; error?: string }>({
    actionName: 'beheer-nda-signatures.resendNdaInvite',
    feature: 'nda',
    fallbackErrorMessage: 'Opnieuw versturen van NDA-uitnodiging mislukt.',
    audit: { action: 'nda.signature.invite_resent' },
    handler: async (signatureId, ctx) => {
        const rows = await db
            .select()
            .from(schema.nda_signatures)
            .where(eq(schema.nda_signatures.id, signatureId))
            .limit(1);
        if (rows.length === 0) {
            return { success: false, error: 'Deze NDA staat niet meer open om te versturen' };
        }
        const row = rows[0];
        if (row.status !== 'pending') {
            return { success: false, error: 'Deze NDA staat niet meer open om te versturen' };
        }

        const [memberRows, committeeRows] = await Promise.all([
            db
                .select({
                    email: schema.directus_users.email,
                    firstName: schema.directus_users.first_name,
                    lastName: schema.directus_users.last_name,
                })
                .from(schema.directus_users)
                .where(eq(schema.directus_users.id, row.user_id))
                .limit(1),
            db
                .select({ name: schema.committees.name })
                .from(schema.committees)
                .where(eq(schema.committees.id, row.committee_id))
                .limit(1),
        ]);

        const member = memberRows[0];
        if (!member.email) {
            return { success: false, error: 'Geen e-mailadres bekend voor dit lid' };
        }

        const committeeName = committeeRows[0]?.name ?? 'de commissie';
        const siteUrl = await getSiteUrl();
        await sendNdaMail(member.email, 'nda-invite', {
            name: `${member.firstName ?? ''} ${member.lastName ?? ''}`.trim(),
            committeeName,
            signUrl: `${siteUrl}/profiel/nda/${signatureId}`,
        });

        await db
            .update(schema.nda_signatures)
            .set({ sent_at: new Date().toISOString() })
            .where(eq(schema.nda_signatures.id, signatureId));

        ctx.setAudit({
            resource: { type: 'nda_signature', id: String(signatureId), label: `NDA #${signatureId} (${committeeName})` },
            metadata: { committee_id: row.committee_id, user_id: row.user_id },
        });

        revalidatePath(`/beheer/nda/${row.committee_id}`);
        return { success: true };
    },
});

export async function resendNdaInvite(signatureId: number): Promise<{ success: boolean; error?: string }> {
    return executeResendNdaInvite(signatureId);
}

const executeSendRenewalReminderToMember = withBeheerAction<number, number, { success: boolean; error?: string }>({
    actionName: 'beheer-nda-signatures.sendRenewalReminderToMember',
    feature: 'nda',
    fallbackErrorMessage: 'Versturen van verlengingsherinnering mislukt.',
    audit: { action: 'nda.signature.renewal_reminded' },
    handler: async (expiredSignatureId, ctx) => {
        const rows = await db
            .select()
            .from(schema.nda_signatures)
            .where(eq(schema.nda_signatures.id, expiredSignatureId))
            .limit(1);
        if (rows.length === 0) {
            return { success: false, error: 'NDA niet gevonden' };
        }
        const row = rows[0];
        if (row.status !== 'expired') {
            return { success: false, error: 'Deze NDA is niet verlopen' };
        }

        const [templateRows, memberRows, committeeRows] = await Promise.all([
            db
                .select()
                .from(schema.nda_templates)
                .where(and(eq(schema.nda_templates.committee_id, row.committee_id), eq(schema.nda_templates.status, 'signed')))
                .orderBy(desc(schema.nda_templates.year))
                .limit(1),
            db
                .select({
                    email: schema.directus_users.email,
                    firstName: schema.directus_users.first_name,
                    lastName: schema.directus_users.last_name,
                })
                .from(schema.directus_users)
                .where(eq(schema.directus_users.id, row.user_id))
                .limit(1),
            db
                .select({ name: schema.committees.name })
                .from(schema.committees)
                .where(eq(schema.committees.id, row.committee_id))
                .limit(1),
        ]);

        if (templateRows.length === 0) {
            return { success: false, error: 'Upload en bevestig eerst een nieuwe NDA voor deze commissie' };
        }
        const template = templateRows[0];
        const member = memberRows[0];
        if (!member.email) {
            return { success: false, error: 'Geen e-mailadres bekend voor dit lid' };
        }
        const committeeName = committeeRows[0]?.name ?? 'de commissie';

        const inserted = await db
            .insert(schema.nda_signatures)
            .values({
                nda_template_id: template.id,
                committee_id: row.committee_id,
                user_id: row.user_id,
                status: 'pending',
                sent_at: new Date().toISOString(),
            })
            .returning({ id: schema.nda_signatures.id });

        const signatureId = inserted[0]?.id;
        if (!signatureId) {
            return { success: false, error: 'Aanmaken van nieuwe NDA mislukt' };
        }

        const siteUrl = await getSiteUrl();
        await sendNdaMail(member.email, 'nda-renewal-reminder', {
            name: `${member.firstName ?? ''} ${member.lastName ?? ''}`.trim(),
            committeeName,
            signUrl: `${siteUrl}/profiel/nda/${signatureId}`,
        });

        ctx.setAudit({
            resource: {
                type: 'nda_signature',
                id: String(signatureId),
                label: `Verlenging NDA #${signatureId} (${committeeName})`,
            },
            metadata: {
                expired_signature_id: expiredSignatureId,
                new_signature_id: signatureId,
                committee_id: row.committee_id,
                user_id: row.user_id,
            },
        });

        revalidatePath(`/beheer/nda/${row.committee_id}`);
        return { success: true };
    },
});

export async function sendRenewalReminderToMember(
    expiredSignatureId: number
): Promise<{ success: boolean; error?: string }> {
    return executeSendRenewalReminderToMember(expiredSignatureId);
}

const executeRecordHistoricalNdaSignature = withBeheerAction<
    { committeeId: number; userId: string; signedAt: string },
    { committeeId: number; userId: string; signedAt: string },
    { success: boolean; error?: string }
>({
    actionName: 'beheer-nda-signatures.recordHistoricalNdaSignature',
    feature: 'nda',
    fallbackErrorMessage: 'Opslaan mislukt',
    audit: { action: 'nda.signature.historical_recorded' },
    handler: async ({ committeeId, userId, signedAt }, ctx) => {
        const existing = await db
            .select({ id: schema.nda_signatures.id })
            .from(schema.nda_signatures)
            .where(and(eq(schema.nda_signatures.committee_id, committeeId), eq(schema.nda_signatures.user_id, userId)))
            .limit(1);

        if (existing.length > 0) {
            return { success: false, error: 'Dit lid heeft al een NDA-status geregistreerd' };
        }

        const signedIso = new Date(signedAt).toISOString();
        const expiresAt = addYears(signedAt, 1);

        const inserted = await db
            .insert(schema.nda_signatures)
            .values({
                committee_id: committeeId,
                user_id: userId,
                nda_template_id: null,
                status: 'signed',
                is_legacy: true,
                signed_at: signedIso,
                expires_at: expiresAt,
            })
            .returning({ id: schema.nda_signatures.id });

        ctx.setAudit({
            resource: {
                type: 'nda_signature',
                id: inserted[0]?.id ? String(inserted[0].id) : `${committeeId}:${userId}`,
                label: `Historische NDA commissie #${committeeId}`,
            },
            after: {
                committee_id: committeeId,
                user_id: userId,
                status: 'signed',
                signed_at: signedIso,
                expires_at: expiresAt,
            },
        });

        revalidatePath(`/beheer/nda/${committeeId}`);
        revalidatePath('/beheer/nda');
        return { success: true };
    },
});

export async function recordHistoricalNdaSignature(
    committeeId: number,
    userId: string,
    signedAt: string
): Promise<{ success: boolean; error?: string }> {
    return executeRecordHistoricalNdaSignature({ committeeId, userId, signedAt });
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
                    const siteUrl = await getSiteUrl();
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
            const member = memberRows[0];
            if (!member.email) continue;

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

            const siteUrl = await getSiteUrl();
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

export type CheckExpiredNdasResult =
    | { success: true; expiredCount: number; renewalsSent: number }
    | { success: false; error: string };

const executeCheckExpiredAndRenewNdas = withBeheerAction<void, void, CheckExpiredNdasResult>({
    actionName: 'beheer-nda-signatures.checkExpiredAndRenewNdas',
    feature: 'nda',
    fallbackErrorMessage: 'Controleren van verlopen NDA-ondertekeningen mislukt.',
    audit: { action: 'nda.signature.expiry_checked' },
    handler: async (_input, ctx) => {
        const result = await runNdaExpiryCheckInternal();
        ctx.setAudit({
            resource: { type: 'nda_expiry_check', id: 'manual', label: 'NDA verloopcheck' },
            metadata: {
                expired_count: result.expiredCount,
                renewals_sent: result.renewalsSent,
            },
        });
        revalidatePath('/beheer/nda');
        return { success: true, ...result };
    },
});

export async function checkExpiredAndRenewNdas(): Promise<CheckExpiredNdasResult> {
    return executeCheckExpiredAndRenewNdas(undefined);
}
