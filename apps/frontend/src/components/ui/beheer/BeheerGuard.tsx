import 'server-only';

import { Container } from '@mantine/core';
import { checkBeheerAccess } from '@/server/actions/beheer/beheer-utils.actions';
import BeheerUnauthorized from '@/components/ui/beheer/BeheerUnauthorized';
import { canExportFeature, canToggleBeheerVisibility, checkFeatureAccess } from '@/shared/lib/permissions';
import type { BeheerFeature } from '@salvemundi/validations/permissions';
import type { ReactNode } from 'react';
import { GuardAccessClientProvider } from './BeheerGuardClient';

interface BeheerGuardProps {
    children: ReactNode;
    feature: BeheerFeature;
    title: string;
    description: string;
}

export default async function BeheerGuard({
    children,
    feature,
    title,
    description
}: BeheerGuardProps) {
    const accessData = await checkBeheerAccess();

    if (!accessData.user) {
        return (
            <Container size="xl" py="lg">
                <BeheerUnauthorized title={title} description={description} />
            </Container>
        );
    }

    const committeesList = accessData.user.committees;
    const { hasAccess } = checkFeatureAccess(committeesList, feature);

    if (!hasAccess) {
        return (
            <Container size="xl" py="lg">
                <BeheerUnauthorized title={title} description={description} />
            </Container>
        );
    }

    const canToggleVisibility = canToggleBeheerVisibility(committeesList, feature);
    const canExport = canExportFeature(committeesList, feature);

    return (
        <GuardAccessClientProvider canToggleVisibility={canToggleVisibility} canExport={canExport}>
            {children}
        </GuardAccessClientProvider>
    );
}