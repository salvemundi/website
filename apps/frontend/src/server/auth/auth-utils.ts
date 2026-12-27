import 'server-only';

import { cache } from "react";
import { unstable_cache } from "next/cache";
import { cookies, headers } from "next/headers";
import { type schema } from "@salvemundi/db";
import { auth } from "@/server/auth/auth";
import {
    canExportFeature,
    canToggleBeheerVisibility,
    checkFeatureAccess,
    getPermissions,
    hasAnyBeheerAccess,
} from "@/shared/lib/permissions";
import { type BeheerFeature } from "@salvemundi/validations/permissions";
import { type LogImpersonator } from "@salvemundi/logging";
import { type EnrichedUser, type ExtendedSession, type ImpersonationInfo } from "@/types/auth";
import { fetchUserCommitteesDb, fetchUserMetadataDb } from "@/server/internal/leden/leden-db.utils";
import { isBirthdayTodayInAmsterdam } from '@/shared/lib/seasonal-effects';
import { safeConsoleError } from '@/shared/lib/logger';

type DirectusUserSelect = typeof schema.directus_users.$inferSelect;
type CommitteeSelect = typeof schema.committees.$inferSelect;

export interface BeheerUser extends EnrichedUser {
    committees: CommitteeSelect[];
    permissions?: string[];
}

export interface BeheerAccessResult {
    isAuthorized: boolean;
    user: BeheerUser | null;
    isIct: boolean;
    impersonation: ImpersonationInfo | null;
}

export interface BeheerFeatureAccess {
    user: BeheerUser;
    isLeader: boolean;
    canToggleVisibility: boolean;
    canExport: boolean;
    impersonatedBy: LogImpersonator | null;
}

const getCachedUserEnrichment = (userId: string) => unstable_cache(
    async () => {
        const [metadata, committees] = await Promise.all([
            fetchUserMetadataDb(userId),
            fetchUserCommitteesDb(userId)
        ]);
        return {
            metadata: metadata as DirectusUserSelect | null,
            committees: committees as CommitteeSelect[] | null
        };
    },
    ['user-enrichment-v1', userId],
    { revalidate: 10, tags: ['user-enrichment'] }
)();

export async function resolveBeheerAccess(): Promise<BeheerAccessResult> {
    try {
        await headers();
    } catch (error) {
        safeConsoleError('[auth-utils.ts][resolveBeheerAccess] Failed to fetch headers', error);
        return { isAuthorized: false, user: null, isIct: false, impersonation: null };
    }

    try {
        const session = await getEnrichedSession();
        if (!session?.user) {
            return { isAuthorized: false, user: null, isIct: false, impersonation: null };
        }

        const user: BeheerUser = {
            ...session.user,
            committees: [],
        };

        try {
            const { metadata, committees } = await getCachedUserEnrichment(user.id);

            if (metadata) {
                user.membership_status = metadata.membership_status;
                user.membership_expiry = metadata.membership_expiry;
                user.minecraft_username = metadata.minecraft_username;
                user.phone_number = metadata.phone_number;
                user.date_of_birth = metadata.date_of_birth;
                user.isBirthdayToday = isBirthdayTodayInAmsterdam(metadata.date_of_birth);
                user.entra_id = metadata.entra_id;
            }
            if (committees) {
                user.committees = committees;
            }
        } catch (error) {
            safeConsoleError('[auth-utils.ts][resolveBeheerAccess] Error while enriching user', error);
        }

        const firstName = user.first_name ?? '';
        const lastName = user.last_name ?? '';
        if (!user.name && (firstName || lastName)) {
            user.name = `${firstName} ${lastName}`.trim();
        }

        const currentCommittees = user.committees;
        const permissions = getPermissions(currentCommittees);
        const isIct = permissions.includes('ict');

        user.permissions = permissions;

        const isAuthorized = hasAnyBeheerAccess(currentCommittees);

        let impersonationInfo: ImpersonationInfo | null = null;

        if (session.impersonatedBy) {
            impersonationInfo = {
                id: session.impersonatedBy.id,
                name: session.impersonatedBy.name,
                email: session.impersonatedBy.email,
                canImpersonate: session.impersonatedBy.canImpersonate,
                targetName: session.user.name || session.user.email,
                targetCommittees: user.committees.map(c => c.name)
            };
        } else {
            const cookieStore = await cookies();
            const testToken = cookieStore.get('directus_impersonation_token')?.value;

            if (testToken) {
                const infoCookie = cookieStore.get('impersonation_info')?.value;

                if (!infoCookie) {
                    safeConsoleError('[auth-utils.ts][resolveBeheerAccess] Test token is present, but impersonation_info cookie is missing.');
                } else {
                    try {
                        const parsed = JSON.parse(infoCookie) as { impersonatorName?: string; targetName?: string; targetCommittees?: string[] };

                        if (parsed.impersonatorName && parsed.targetName) {
                            impersonationInfo = {
                                id: '',
                                email: '',
                                canImpersonate: true,
                                name: parsed.impersonatorName,
                                targetName: parsed.targetName,
                                targetCommittees: parsed.targetCommittees || []
                            };
                        } else {
                            safeConsoleError('[auth-utils.ts][resolveBeheerAccess] Test modus session data is corrupt: missing impersonatorName or targetName.');
                        }
                    } catch (error) {
                        safeConsoleError('[auth-utils.ts][resolveBeheerAccess] Failed to parse impersonation_info cookie', error);
                    }
                }
            }
        }

        return {
            isAuthorized,
            user,
            isIct,
            impersonation: impersonationInfo
        };
    } catch (error) {
        safeConsoleError('[auth-utils.ts][resolveBeheerAccess] Error in resolveBeheerAccess', error);
        return { isAuthorized: false, user: null, isIct: false, impersonation: null };
    }
}

export async function requireBeheerFeature(feature: BeheerFeature): Promise<BeheerFeatureAccess> {
    const { user, impersonation } = await resolveBeheerAccess();
    if (!user) {
        throw new Error('Helaas, je bent niet ingelogd en mag deze pagina niet bezoeken.');
    }

    const { hasAccess, isLeader } = checkFeatureAccess(user.committees, feature);
    if (!hasAccess) {
        throw new Error('Helaas, je hebt geen rechten om deze pagina te bezoeken.');
    }

    const canToggleVisibility = canToggleBeheerVisibility(user.committees, feature);
    const canExport = canExportFeature(user.committees, feature);
    const impersonatedBy: LogImpersonator | null = impersonation
        ? {
              id: impersonation.id || null,
              label: impersonation.name,
          }
        : null;

    return { user, isLeader, canToggleVisibility, canExport, impersonatedBy };
}

async function fetchEnrichedSession(requestHeaders?: Headers): Promise<ExtendedSession | null> {
    try {
        const h = requestHeaders ?? await headers().catch((error) => {
            safeConsoleError('[auth-utils.ts][getEnrichedSession] Header retrieval failed', error);
            return null;
        });

        if (!h) return null;

        const cookieHeader = h.get('cookie') || '';
        if (!cookieHeader.includes('better-auth')) {
            return null;
        }

        const session = await auth.api.getSession({
            headers: h
        });

        if (session && typeof session === 'object' && 'user' in session && 'session' in session) {
            return session as ExtendedSession;
        }

        return null;
    } catch (error) {
        const stack = error instanceof Error ? error.stack : new Error().stack;
        const errObj = error as Record<string, unknown>;
        safeConsoleError('[auth-utils.ts][getEnrichedSession] Critical failure', {
            message: error instanceof Error ? error.message : String(error),
            stack,
            cause: errObj.cause,
            body: errObj.body,
            status: errObj.status,
            errorObject: error
        });
        throw error;
    }
}

const getEnrichedSessionCached = cache(async (): Promise<ExtendedSession | null> => {
    return fetchEnrichedSession();
});

// createRedisSessionPlugin enriches session.user (including session.user.committees) during auth.api.getSession().
export async function getEnrichedSession(requestHeaders?: Headers): Promise<ExtendedSession | null> {
    if (requestHeaders) {
        return fetchEnrichedSession(requestHeaders);
    }
    return getEnrichedSessionCached();
}
