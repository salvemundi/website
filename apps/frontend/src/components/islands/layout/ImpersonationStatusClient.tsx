'use client';

import { useEffect, useState } from 'react';
import { useAuth } from '@/features/auth/providers/auth-provider';
import { checkBeheerAccess } from '@/server/actions/beheer/beheer-utils.actions';
import ImpersonationBanner from '@/components/ui/beheer/ImpersonationBanner';
import type { ImpersonationInfo } from '@/types/auth';

interface ImpersonationStatusClientProps {
    initialImpersonation?: ImpersonationInfo | null;
}

export function ImpersonationStatusClient({ initialImpersonation = null }: ImpersonationStatusClientProps) {
    const { isAuthenticated, user, isPending } = useAuth();
    const [impersonation, setImpersonation] = useState<ImpersonationInfo | null>(initialImpersonation);

    useEffect(() => {
        setImpersonation(initialImpersonation);
    }, [initialImpersonation]);

    const userId = user?.id ?? null;
    const canPotentiallyImpersonate = Boolean(
        user?.permissions?.includes('ict') ||
        (user?.committees && user.committees.length > 0)
    );

    useEffect(() => {
        if (isPending) return;

        if (!isAuthenticated || !userId || !canPotentiallyImpersonate) {
            setImpersonation(null);
            return;
        }

        if (initialImpersonation) {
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
    }, [isPending, isAuthenticated, userId, canPotentiallyImpersonate, initialImpersonation]);

    if (!impersonation || !impersonation.targetName) return null;

    return (
        <ImpersonationBanner
            targetName={impersonation.targetName}
            impersonatorName={impersonation.name}
            committees={impersonation.targetCommittees ?? []}
        />
    );
}
