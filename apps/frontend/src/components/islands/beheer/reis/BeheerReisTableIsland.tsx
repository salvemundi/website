'use client';

import { useState } from 'react';
import { Stack } from '@mantine/core';
import type { Trip, TripSignup } from '@salvemundi/validations';
import ReisFilters from '@/components/beheer/reis/ReisFilters';
import ReisTable from '@/components/beheer/reis/ReisTable';
import { ConfirmModal } from '@/shared/ui/ConfirmModal';
import { useBeheerToast } from '@/hooks/use-beheer-toast';
import { triggerCsvDownload } from '@/lib/utils/export';
import { exportTripSignupsCsvAction } from '@/server/actions/beheer/reis/beheer-reis-signups.actions';
import { useTripActions } from '@/hooks/use-trip-actions';
import {
    getStatusChangeConfirmMessage,
    shouldConfirmStatusChange,
} from '@/lib/reis/trip-beheer.utils';

interface BeheerReisTableIslandProps {
    initialSignups: TripSignup[];
    trip: Trip;
}

type PendingConfirmAction =
    | { type: 'delete'; signup: TripSignup }
    | { type: 'status'; signup: TripSignup; nextStatus: string };

export default function BeheerReisTableIsland({
    initialSignups = [],
    trip,
}: BeheerReisTableIslandProps) {
    const { showToast } = useBeheerToast();

    const { signups, actionStates, handleStatusChange, handleDelete } = useTripActions(
        initialSignups,
        showToast
    );

    const [searchQuery, setSearchQuery] = useState('');
    const [statusFilter, setStatusFilter] = useState<string>('all');
    const [roleFilter, setRoleFilter] = useState<string>('all');
    const [isExporting, setIsExporting] = useState(false);
    const [pendingConfirm, setPendingConfirm] = useState<PendingConfirmAction | null>(null);

    const requestStatusChange = (signup: TripSignup, nextStatus: string) => {
        if (signup.status === nextStatus) return;
        if (shouldConfirmStatusChange(signup.status, nextStatus)) {
            setPendingConfirm({ type: 'status', signup, nextStatus });
            return;
        }
        handleStatusChange(signup.id, nextStatus);
    };

    const requestDelete = (signup: TripSignup) => {
        setPendingConfirm({ type: 'delete', signup });
    };

    const handleConfirmAction = () => {
        if (!pendingConfirm) return;
        const current = pendingConfirm;
        setPendingConfirm(null);

        if (current.type === 'delete') {
            handleDelete(current.signup.id);
        } else {
            handleStatusChange(current.signup.id, current.nextStatus);
        }
    };

    const filteredSignups = signups
        .filter((signup) => {
            if (searchQuery) {
                const queryText = searchQuery.toLowerCase();
                const fullName = `${signup.first_name} ${signup.last_name}`.toLowerCase();
                if (!fullName.includes(queryText) && !signup.email.toLowerCase().includes(queryText))
                    return false;
            }
            if (statusFilter !== 'all' && signup.status !== statusFilter) return false;
            if (roleFilter === 'driver') {
                if (!signup.willing_to_drive) return false;
            } else if (roleFilter !== 'all') {
                if (signup.role !== roleFilter) return false;
            }
            return true;
        })
        .sort((a, b) => b.id - a.id);

    const downloadCSVExport = async () => {
        if (filteredSignups.length === 0 || isExporting) return;
        setIsExporting(true);
        try {
            const res = await exportTripSignupsCsvAction({
                tripId: trip.id,
                searchQuery,
                statusFilter,
                roleFilter,
            });
            if (!res.success) {
                showToast(res.error || 'Export mislukt.', 'error');
                return;
            }
            if (res.rowCount === 0) {
                showToast('Geen aanmeldingen om te exporteren.', 'info');
                return;
            }
            triggerCsvDownload(res.csv, res.filename);
            showToast('CSV bestand succesvol gegenereerd', 'success');
        } catch {
            showToast('Export mislukt.', 'error');
        } finally {
            setIsExporting(false);
        }
    };

    const confirmTitle =
        pendingConfirm?.type === 'delete' ? 'Aanmelding verwijderen' : 'Status wijzigen';
    const confirmMessage =
        pendingConfirm?.type === 'delete'
            ? `Weet je zeker dat je de aanmelding van ${pendingConfirm.signup.first_name} ${pendingConfirm.signup.last_name} wilt verwijderen?`
            : pendingConfirm?.type === 'status'
              ? getStatusChangeConfirmMessage(pendingConfirm.nextStatus)
              : '';

    return (
        <Stack gap="lg" w="100%">
            <ReisFilters
                searchQuery={searchQuery}
                onSearchChange={setSearchQuery}
                statusFilter={statusFilter}
                onStatusChange={setStatusFilter}
                roleFilter={roleFilter}
                onRoleChange={setRoleFilter}
                onDownloadCSV={() => {
                    void downloadCSVExport();
                }}
                isExporting={isExporting}
                tripId={trip.id}
            />

            <ReisTable
                tripId={trip.id}
                filteredSignups={filteredSignups}
                actionStates={actionStates}
                onStatusChange={requestStatusChange}
                onDelete={requestDelete}
                isBusTrip={!!trip.is_bus_trip}
            />

            <ConfirmModal
                opened={pendingConfirm !== null}
                onClose={() => setPendingConfirm(null)}
                onConfirm={handleConfirmAction}
                title={confirmTitle}
                message={confirmMessage}
                confirmLabel={pendingConfirm?.type === 'delete' ? 'Verwijderen' : 'Wijzigen'}
                confirmColor={pendingConfirm?.type === 'delete' ? 'error' : 'accent'}
            />
        </Stack>
    );
}
