'use client';

import { useState, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { Plus, Trash } from 'lucide-react';
import { Button, Container, Group, Stack } from '@mantine/core';
import { PageHeader } from '@/shared/ui/PageHeader';
import { ConfirmModal } from '@/shared/ui/ConfirmModal';
import BeheerReisSwitcher, { ArchivedTripBanner } from '@/components/ui/beheer/BeheerReisSwitcher';
import ReisVisibilityToggle from '@/components/islands/beheer/reis/ReisVisibilityToggle';
import ReisForm from '@/components/beheer/reis/ReisForm';
import { deleteTrip } from '@/server/actions/beheer/reis/beheer-reis-core.actions';
import type { Trip } from '@salvemundi/validations';
import { useBeheerToast } from '@/hooks/use-beheer-toast';
import { safeConsoleError } from '@/server/utils/logger';
import { buildBeheerReisHref, type BeheerTripSummary } from '@/lib/reis/trip-beheer.utils';

interface ReisSettingsIslandProps {
    trips: Trip[];
    selectedTrip: Trip | null;
    isArchived: boolean;
    defaultActiveTrip: BeheerTripSummary | null;
    initialSettings: { show: boolean };
    canToggleVisibility: boolean;
}

export default function ReisSettingsIsland({
    trips,
    selectedTrip,
    isArchived,
    defaultActiveTrip,
    initialSettings,
    canToggleVisibility,
}: ReisSettingsIslandProps) {
    const router = useRouter();
    const { showToast } = useBeheerToast();
    const [isAdding, setIsAdding] = useState(!selectedTrip);
    const [deleteModalOpen, setDeleteModalOpen] = useState(false);
    const [isDeleting, setIsDeleting] = useState(false);

    const handleSuccess = useCallback(
        (message: string, createdTripId?: number) => {
            showToast(message, 'success');
            setIsAdding(false);
            if (createdTripId) {
                router.push(buildBeheerReisHref('/beheer/reis/instellingen', createdTripId));
            } else {
                router.refresh();
            }
        },
        [router, showToast]
    );

    const handleDeleteConfirm = async () => {
        if (!selectedTrip) return;

        setIsDeleting(true);
        try {
            const res = await deleteTrip(selectedTrip.id);
            if (res.success) {
                setDeleteModalOpen(false);
                showToast('Reis succesvol verwijderd', 'success');
                router.push('/beheer/reis/instellingen');
                router.refresh();
            } else {
                showToast(res.error || 'Verwijderen mislukt', 'error');
            }
        } catch (error) {
            safeConsoleError('[ReisSettingsIsland.tsx][handleDeleteConfirm] ', error);
            showToast('Er is een fout opgetreden', 'error');
        } finally {
            setIsDeleting(false);
        }
    };

    const pageTitle = isAdding
        ? 'Nieuwe Reis'
        : selectedTrip?.name
          ? `${selectedTrip.name} - Instellingen`
          : 'Reis Instellingen';

    return (
        <Container size="xl" py="lg">
            <Stack gap="lg">
                <PageHeader
                    title={pageTitle}
                    backHref={buildBeheerReisHref('/beheer/reis', selectedTrip?.id)}
                    actions={
                        <Group gap="xs" wrap="wrap">
                            {!isAdding && selectedTrip && (
                                <BeheerReisSwitcher trips={trips} activeTripId={selectedTrip.id} />
                            )}
                            <ReisVisibilityToggle
                                initialVisible={initialSettings.show}
                                canToggle={canToggleVisibility}
                                showReadOnlyBadge
                            />
                            {!isAdding && (
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    onClick={() => setIsAdding(true)}
                                    leftSection={<Plus size={16} />}
                                >
                                    Nieuwe reis
                                </Button>
                            )}
                            {!isAdding && selectedTrip && (
                                <Button
                                    type="button"
                                    color="error"
                                    variant="light"
                                    size="sm"
                                    onClick={() => setDeleteModalOpen(true)}
                                    loading={isDeleting}
                                    leftSection={<Trash size={14} />}
                                >
                                    Verwijderen
                                </Button>
                            )}
                        </Group>
                    }
                />

                {!isAdding && isArchived && selectedTrip && (
                    <ArchivedTripBanner trip={selectedTrip} defaultActiveTrip={defaultActiveTrip} />
                )}

                <ReisForm
                    key={isAdding ? 'new-trip' : String(selectedTrip?.id ?? 'new-trip')}
                    editingTrip={isAdding ? null : selectedTrip}
                    isAdding={isAdding}
                    onCancel={isAdding && selectedTrip ? () => setIsAdding(false) : undefined}
                    onSuccess={handleSuccess}
                />
            </Stack>

            <ConfirmModal
                opened={deleteModalOpen}
                onClose={() => setDeleteModalOpen(false)}
                onConfirm={() => {
                    void handleDeleteConfirm();
                }}
                title="Reis verwijderen"
                message={`Weet je zeker dat je "${selectedTrip?.name || 'deze reis'}" wilt verwijderen? Dit verwijdert ook alle bijbehorende aanmeldingen.`}
                confirmLabel="Verwijderen"
                confirmColor="error"
                loading={isDeleting}
            />
        </Container>
    );
}
