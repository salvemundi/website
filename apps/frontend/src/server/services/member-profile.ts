import 'server-only';
import { z } from 'zod';
import { updateProfileSchema } from '@salvemundi/validations/schema/profiel.zod';
import { db, schema } from '@salvemundi/db';
import { and, eq, isNull } from 'drizzle-orm';
import { revalidatePath, revalidateTag } from 'next/cache';
import { triggerUserSyncAction } from '@/server/actions/infrastructure/azure-sync/sync-tasks.actions';
import { clearSessionCache } from '@/server/auth/session-utils';
import { safeConsoleError } from '@/server/utils/logger';
import { isActiveMember } from '@salvemundi/validations';
import { sendWhitelistWebhook } from '@/server/actions/infrastructure/mc-whitelist.actions';
import { fetchInternalService } from '@/server/utils/internal-service';

interface AzureErrorResponse {
    details?: string;
    error?: string | { code?: string; message?: string };
    code?: string;
    message?: string;
}

export async function updateUserProfileForUser(
    data: z.infer<typeof updateProfileSchema>,
    user: { id: string; entra_id?: string | null }
): Promise<{ success: boolean; error?: string }> {

    if (!user.id) {
        return { success: false, error: 'Je bent niet ingelogd.' };
    }

    const parsed = updateProfileSchema.safeParse(data);
    if (!parsed.success) {
        return { success: false, error: parsed.error.issues[0]?.message ?? 'Ongeldige data' };
    }

    const AZURE_MGMT_URL = process.env.AZURE_MANAGEMENT_SERVICE_URL;

    try {
        const { checkRateLimit } = await import('@/server/utils/ratelimit');
        const rateLimitResult = await checkRateLimit(
            `profile-update:${user.id}`,
            10,
            300,
            'Te veel wijzigingen. Probeer het over 5 minuten opnieuw.'
        );
        if (!rateLimitResult.success) return rateLimitResult;

        const entraId = user.entra_id;

        if (parsed.data.date_of_birth !== undefined) {
            const existingUser = await db.query.directus_users.findFirst({
                columns: { date_of_birth: true, entra_id: true },
                where: eq(schema.directus_users.id, user.id),
            });

            if (!existingUser) {
                return { success: false, error: 'Account niet gevonden.' };
            }

            if (existingUser.date_of_birth) {
                return {
                    success: false,
                    error: 'Je geboortedatum is al ingesteld en kan niet zelf worden gewijzigd. Neem contact op met het bestuur als deze niet klopt.',
                };
            }

            const resolvedEntraId = existingUser.entra_id ?? entraId;
            if (!resolvedEntraId) {
                return {
                    success: false,
                    error: 'Je account is nog niet gekoppeld aan Microsoft Entra ID.',
                };
            }

            const serviceResult = await fetchInternalService(
                'Microsoft Entra-beheerservice',
                AZURE_MGMT_URL,
                `/api/users/${encodeURIComponent(resolvedEntraId)}`,
                {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        dateOfBirth: parsed.data.date_of_birth,
                        onlyIfDateOfBirthEmpty: true,
                    }),
                }
            );

            if (!serviceResult.ok) {
                return { success: false, error: serviceResult.userMessage };
            }

            const azureRes = serviceResult.response;
            if (!azureRes.ok) {
                const errorData = await azureRes.json().catch(() => ({})) as AzureErrorResponse;
                const nestedError = typeof errorData.error === 'object' ? errorData.error : undefined;
                const safeErrorCode = nestedError?.code || errorData.code || String(azureRes.status);
                const safeDetails = nestedError?.message || errorData.details || errorData.message || '';

                safeConsoleError(
                    `[member-profile.ts][updateUserProfileForUser] Azure AD date_of_birth update failed [${safeErrorCode}]`,
                    safeDetails
                );

                if (azureRes.status === 409 || safeErrorCode === 'DATE_OF_BIRTH_ALREADY_SET') {
                    await triggerUserSyncAction(resolvedEntraId, { fields: ['geboortedatum'] }).catch((error: unknown) => {
                        safeConsoleError('[member-profile.ts][updateUserProfileForUser] Error syncing existing date_of_birth:', error);
                    });
                    await clearSessionCache();
                    revalidateTag('user-enrichment', 'max');
                    revalidatePath('/profiel');
                    return {
                        success: false,
                        error: 'Je geboortedatum is al bekend in Microsoft Entra ID en kan niet zelf worden gewijzigd.',
                    };
                }

                if (
                    safeDetails.includes('Insufficient privileges') ||
                    safeDetails.includes('Authorization_RequestDenied') ||
                    azureRes.status === 403
                ) {
                    return {
                        success: false,
                        error: 'Als ICT-beheerder kun je je geboortedatum niet via de website bewerken vanwege Azure AD beveiligingslimieten. Pas dit handmatig aan in het Microsoft Entra-portal.',
                    };
                }

                return {
                    success: false,
                    error: 'Opslaan van je geboortedatum in Microsoft Entra ID is mislukt. Probeer het later opnieuw.',
                };
            }

            const updatedRows = await db
                .update(schema.directus_users)
                .set({ date_of_birth: parsed.data.date_of_birth })
                .where(
                    and(
                        eq(schema.directus_users.id, user.id),
                        isNull(schema.directus_users.date_of_birth)
                    )
                )
                .returning({ id: schema.directus_users.id });

            if (updatedRows.length === 0) {
                return {
                    success: false,
                    error: 'Je geboortedatum is al ingesteld en kan niet zelf worden gewijzigd.',
                };
            }

            await triggerUserSyncAction(resolvedEntraId, { fields: ['geboortedatum'] }).catch((error: unknown) => {
                safeConsoleError('[member-profile.ts][updateUserProfileForUser] Error triggering date_of_birth sync:', error);
            });
        }

        let previousMinecraftUsername: string | null = null;
        if (parsed.data.minecraft_username !== undefined) {
            const existing = await db.query.directus_users.findFirst({
                columns: { minecraft_username: true, membership_expiry: true, membership_status: true },
                where: eq(schema.directus_users.id, user.id),
            });
            previousMinecraftUsername = existing?.minecraft_username || null;

            // Clearing or keeping the current name is always allowed; setting a new one requires a valid membership
            const newUsername = parsed.data.minecraft_username || null;
            if (newUsername && newUsername !== previousMinecraftUsername && !isActiveMember(existing)) {
                return { success: false, error: 'Je hebt een geldig lidmaatschap nodig om je Minecraft-naam in te stellen.' };
            }
        }

        if (parsed.data.phone_number && entraId) {
            const serviceResult = await fetchInternalService(
                'Microsoft Entra-beheerservice',
                AZURE_MGMT_URL,
                `/api/users/${encodeURIComponent(entraId)}`,
                {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ phoneNumber: parsed.data.phone_number }),
                }
            );

            if (!serviceResult.ok) {
                return { success: false, error: serviceResult.userMessage };
            }

            const azureRes = serviceResult.response;
            if (!azureRes.ok) {
                const errorData = await azureRes.json().catch(() => ({})) as AzureErrorResponse;
                safeConsoleError('[profiel-update.actions.ts][updateUserProfile] Azure AD phone number update failed:', errorData);

                const details = errorData.details || '';
                if (details.includes('Insufficient privileges')) {
                    return {
                        success: false,
                        error: 'Als ICT-beheerder kun je je telefoonnummer niet via de website bewerken vanwege Azure AD beveiligingslimieten. Pas dit handmatig aan in het Microsoft Entra-portal.'
                    };
                }

                return {
                    success: false,
                    error: `Azure AD update mislukt: ${details || 'Ongeldig telefoonnummer of service onbeschikbaar.'}`
                };
            }

            await triggerUserSyncAction(entraId).catch((error: unknown) => {
                safeConsoleError(`[profiel-update.actions.ts][updateUserProfile] Error triggering sync:`, error);
            });
        }

        const directusData: { minecraft_username?: string | null; phone_number?: string | null } = {};
        if (parsed.data.minecraft_username !== undefined) {
            directusData.minecraft_username = parsed.data.minecraft_username;
        }

        // Always write the phone number to Directus to ensure it's saved locally immediately
        if (parsed.data.phone_number !== undefined) {
            directusData.phone_number = parsed.data.phone_number;
        }

        if (Object.keys(directusData).length > 0) {
            await db.update(schema.directus_users)
                .set(directusData)
                .where(eq(schema.directus_users.id, user.id));
        }

        // Only touch the whitelist once the database update has succeeded
        if (parsed.data.minecraft_username !== undefined) {
            const newUsername = parsed.data.minecraft_username || null;
            if (previousMinecraftUsername && previousMinecraftUsername !== newUsername) {
                await sendWhitelistWebhook('remove', user.id, previousMinecraftUsername);
            }
            if (newUsername && newUsername !== previousMinecraftUsername) {
                await sendWhitelistWebhook('add', user.id, newUsername);
            }
        }

        await clearSessionCache();
        revalidateTag('user-enrichment', 'max');

        revalidatePath('/profiel');
        revalidatePath('/profiel', 'page');
        revalidatePath('/', 'layout');
        return { success: true };
    } catch (error: unknown) {
        safeConsoleError('[profiel-update.actions.ts][updateUserProfile] Profile update failed:', error);
        return { success: false, error: 'Bijwerken mislukt door een onbekende systeemfout.' };
    }
}
