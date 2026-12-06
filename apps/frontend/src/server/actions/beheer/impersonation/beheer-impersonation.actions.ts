'use server';

import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { type DirectusUser } from '@salvemundi/validations/schema/members.zod';
import { getRedis } from '@/server/auth/redis-client';
import { getEnrichedSession } from '@/server/auth/auth-utils';
import { clearSessionCache } from '@/server/auth/session-utils';
import { checkBeheerAccess } from '@/server/actions/beheer/beheer-utils.actions';
import { withBeheerAction } from '@/server/actions/action-wrapper';
import { logFrontendAction } from '@/server/utils/audit-logger';

const IMPERSONATION_TOKEN_COOKIE = 'directus_impersonation_token';

type SetImpersonateResult = { success: true; name: string } | { success: false; error: string };

const executeSetImpersonateToken = withBeheerAction<string, string, SetImpersonateResult>({
    actionName: 'beheer-impersonation.setImpersonateToken',
    feature: 'impersonate',
    fallbackErrorMessage: 'Deze token bestaat niet of is verlopen.',
    audit: { action: 'auth.impersonation.started' },
    handler: async (token, ctx) => {
        const directusUrl = process.env.INTERNAL_DIRECTUS_URL;
        if (!directusUrl) {
            return { success: false, error: 'Directus service URL is niet geconfigureerd.' };
        }

        const response = await fetch(`${directusUrl}/users/me?fields=id,first_name,last_name,email,avatar`, {
            method: 'GET',
            headers: {
                Authorization: `Bearer ${token}`,
                'Content-Type': 'application/json',
            },
        });

        if (!response.ok) {
            return { success: false, error: 'Token is ongeldig.' };
        }

        const json = (await response.json()) as { data: DirectusUser };
        const targetUser = json.data;

        const { getImpersonatedUser } = await import('@/server/auth/redis-session/impersonation');
        const targetDbUser = await getImpersonatedUser(token).catch(() => null);

        const cookieStore = await cookies();
        cookieStore.set(IMPERSONATION_TOKEN_COOKIE, token, {
            path: '/',
            maxAge: 7 * 24 * 60 * 60,
            sameSite: 'lax',
            secure: process.env.NODE_ENV === 'production',
            httpOnly: true,
        });

        const impersonatorName = `${ctx.user.first_name || ''} ${ctx.user.last_name || ''}`.trim();
        if (!impersonatorName) {
            return { success: false, error: 'Jouw eigen profiel mist een voor- of achternaam. Dit is verplicht.' };
        }

        let finalTargetName = '';
        let targetCommittees: string[] = [];

        if (targetDbUser) {
            finalTargetName = targetDbUser.name || targetDbUser.email || '';
            targetCommittees = targetDbUser.committees?.map((c) => c.name) || [];
        } else {
            const targetFullName = `${targetUser.first_name || ''} ${targetUser.last_name || ''}`.trim();
            finalTargetName = targetFullName || targetUser.email || '';
        }

        if (!finalTargetName) {
            return {
                success: false,
                error: 'De gekozen test-gebruiker heeft geen naam of e-mailadres. Kan de test-sessie niet starten met ontbrekende data.',
            };
        }

        cookieStore.set(
            'impersonation_info',
            JSON.stringify({
                impersonatorName,
                targetName: finalTargetName,
                targetCommittees,
            }),
            {
                path: '/',
                maxAge: 7 * 24 * 60 * 60,
                sameSite: 'lax',
                secure: process.env.NODE_ENV === 'production',
                httpOnly: false,
            }
        );

        await clearSessionCache();
        const redis = await getRedis();
        await redis.del(`impersonation:${token}`);

        revalidatePath('/beheer/impersonate');
        revalidatePath('/', 'layout');

        ctx.setAudit({
            resource: { type: 'user', id: targetUser.id, label: finalTargetName },
            metadata: {
                started_by: impersonatorName,
                target_user_id: targetUser.id,
                target_committees: targetCommittees,
            },
        });

        return {
            success: true,
            name: finalTargetName,
        };
    },
});

export async function setImpersonateToken(token: string): Promise<SetImpersonateResult> {
    return executeSetImpersonateToken(token);
}

export async function clearImpersonateToken(): Promise<{ success: false; error: string } | undefined> {
    const cookieStore = await cookies();
    const testToken = cookieStore.get(IMPERSONATION_TOKEN_COOKIE)?.value;

    if (!testToken) {
        return { success: false, error: 'Geen actieve testsessie gevonden.' };
    }

    const { impersonation } = await checkBeheerAccess();
    if (!impersonation || !impersonation.canImpersonate) {
        return { success: false, error: 'Je bent niet in test modus of hebt onvoldoende rechten.' };
    }

    const sessionBeforeClear = await getEnrichedSession().catch(() => null);
    const targetNameFromSession = sessionBeforeClear?.user
        ? sessionBeforeClear.user.name ||
          `${sessionBeforeClear.user.first_name || ''} ${sessionBeforeClear.user.last_name || ''}`.trim() ||
          sessionBeforeClear.user.email
        : null;
    const endedById = sessionBeforeClear?.impersonatedBy?.id || impersonation.id || null;
    const endedByName = sessionBeforeClear?.impersonatedBy?.name || impersonation.name || 'Onbekend';
    const targetUserId = sessionBeforeClear?.user.id ?? null;
    const targetUserLabel = impersonation.targetName ?? targetNameFromSession ?? null;

    cookieStore.delete(IMPERSONATION_TOKEN_COOKIE);
    cookieStore.delete('impersonation_info');

    await clearSessionCache();
    const redis = await getRedis();

    if (testToken) {
        await redis.del(`impersonation:${testToken}`);
    }

    await logFrontendAction({
        action: 'auth.impersonation.ended',
        actor: {
            type: 'user',
            id: targetUserId ?? endedById,
            label: targetUserLabel || endedByName,
        },
        impersonatedBy: {
            id: endedById,
            label: endedByName,
        },
        resource: {
            type: 'user',
            id: targetUserId,
            label: targetUserLabel,
        },
        metadata: { ended_by: endedByName },
    });

    revalidatePath('/beheer/impersonate');
    revalidatePath('/', 'layout');
}
