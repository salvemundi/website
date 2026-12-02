'use client';

import { useEffect, useState } from 'react';
import { useAuth } from '@/features/auth/providers/auth-provider';
import { checkBeheerAccess } from '@/server/actions/beheer/beheer-utils.actions';
import ImpersonationBanner from '@/components/ui/beheer/ImpersonationBanner';
import type { ImpersonationInfo } from '@/types/auth';

export function ImpersonationStatusClient() {
    const { isAuthenticated, user } = useAuth();
    const [impersonation, setImpersonation] = useState<ImpersonationInfo | null>(null);

    const userId = user?.id ?? null;
    const canPotentiallyImpersonate = Boolean(
        user?.permissions?.includes('ict') ||
        (user?.committees && user.committees.length > 0)
    );

    useEffect(() => {
        if (!isAuthenticated || !userId || !canPotentiallyImpersonate) {
            setImpersonation(null);
            return;
        }

        let cancelled = false;
        void checkBeheerAccess()
            .then((result) => {
                if (!cancelled) {
                    setImpersonation(result.impersonation);
                }
            })
            .catch(() => {
                if (!cancelled) {
                    setImpersonation(null);
                }
            });

        return () => {
            cancelled = true;
        };
    }, [isAuthenticated, userId, canPotentiallyImpersonate]);

    if (!impersonation || !impersonation.targetName) return null;

    return (
        <ImpersonationBanner
            targetName={impersonation.targetName}
            adminName={impersonation.name}
            committees={impersonation.targetCommittees ?? []}
        />
    );
}
