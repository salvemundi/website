'use client';

import { useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { Container, Group, Stack } from '@mantine/core';
import { PageHeader } from '@/shared/ui/PageHeader';
import BeheerReisSwitcher from '@/components/ui/beheer/BeheerReisSwitcher';
import ReisVisibilityToggle from '@/components/islands/beheer/reis/ReisVisibilityToggle';
import ReisForm from '@/components/beheer/reis/ReisForm';
import type { Trip } from '@salvemundi/validations';
import { useBeheerToast } from '@/hooks/use-beheer-toast';
import { buildBeheerReisHref } from '@/lib/reis/trip-beheer.utils';

interface ReisNewIslandProps {
    trips: Trip[];
    initialSettings: { show: boolean };
    canToggleVisibility: boolean;
}

export default function ReisNewIsland({
    trips,
    initialSettings,
    canToggleVisibility,
}: ReisNewIslandProps) {
    const router = useRouter();
    const { showToast } = useBeheerToast();

    const handleSuccess = useCallback(
        (message: string, createdTripId?: number) => {
            showToast(message, 'success');
            if (createdTripId) {
                router.push(buildBeheerReisHref('/beheer/reis/instellingen', createdTripId));
            } else {
                router.push('/beheer/reis');
            }
        },
        [router, showToast]
    );

    return (
        <Container size="xl" py="lg">
            <Stack gap="lg">
                <PageHeader
                    title="Nieuwe Reis"
                    backHref="/beheer/reis"
                    actions={
                        <Group gap="xs" wrap="wrap">
                            <BeheerReisSwitcher
                                trips={trips}
                                activeTripId={null}
                                targetPath="/beheer/reis/instellingen"
                            />
                            <ReisVisibilityToggle
                                initialVisible={initialSettings.show}
                                canToggle={canToggleVisibility}
                                showReadOnlyBadge
                            />
                        </Group>
                    }
                />

                <ReisForm
                    key="new-trip"
                    editingTrip={null}
                    isAdding
                    onCancel={() => router.push('/beheer/reis')}
                    onSuccess={handleSuccess}
                />
            </Stack>
        </Container>
    );
}
