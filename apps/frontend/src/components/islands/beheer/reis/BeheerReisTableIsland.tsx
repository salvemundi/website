'use client';

import React, { useState, useEffect } from 'react';
import { Stack } from '@mantine/core';
import type { Trip, TripActivity, TripGroup, TripSignup, TripSignupActivity } from '@salvemundi/validations';
import ReisFilters from '@/components/beheer/reis/ReisFilters';
import ReisTable from '@/components/beheer/reis/ReisTable';
import { useBeheerToast } from '@/hooks/use-beheer-toast';
import { triggerCsvDownload } from '@/lib/utils/export';
import BeheerReisSignupModalIsland from './BeheerReisSignupModalIsland';
import { getPaymentStatus, getStatusBadge } from '@/lib/reis/trip-beheer.utils';
import { exportTripSignupsCsvAction } from '@/server/actions/beheer/reis/beheer-reis-signups.actions';
import { useTripActions } from '@/hooks/use-trip-actions';

interface BeheerReisTableIslandProps {
    title?: string;
    initialSignups: TripSignup[];
    initialSignupActivities: Record<number, TripSignupActivity[]>;
    allTripActivities: TripActivity[];
    tripGroups: TripGroup[];
    trip: Trip;
}

export default function BeheerReisTableIsland({
    initialSignups = [],
    initialSignupActivities = {},
    allTripActivities = [],
    trip,
}: BeheerReisTableIslandProps) {
    const { showToast } = useBeheerToast();

    const {
        signups,
        sendingEmailTo,
        actionStates,
        isPending,
        handleStatusChange,
        handleDelete,
        handleResendPaymentEmail,
        handleSave: handleSaveAction,
    } = useTripActions(initialSignups, trip, showToast);

    const [searchQuery, setSearchQuery] = useState('');
    const [statusFilter, setStatusFilter] = useState<string>('all');
    const [roleFilter, setRoleFilter] = useState<string>('all');
    const [isExporting, setIsExporting] = useState(false);
    const [mounted, setMounted] = useState(false);
    const [selectedSignupId, setSelectedSignupId] = useState<number | null>(null);
    const [isEditing, setIsEditing] = useState(false);
    const [selectedActivities, setSelectedActivities] = useState<number[]>([]);
    const formRef = React.useRef<HTMLFormElement>(null);

    const selectedSignup =
        selectedSignupId !== null ? signups.find((s) => s.id === selectedSignupId) || null : null;

    useEffect(() => {
        setMounted(true);
    }, []);

    const openSignup = (signup: TripSignup, edit: boolean = false) => {
        setSelectedSignupId(signup.id);
        setIsEditing(edit);
        const activities = initialSignupActivities[signup.id] ?? [];
        setSelectedActivities(activities.map((a) => Number(a.trip_activity_id || 0)));
    };

    const handleToggleActivity = (id: number) => {
        setSelectedActivities((prev) =>
            prev.includes(id) ? prev.filter((aid) => aid !== id) : [...prev, id]
        );
    };

    const handleSave = (formData: FormData) => {
        if (!selectedSignup) return;
        handleSaveAction(selectedSignup.id, formData, selectedActivities, () => {
            setIsEditing(false);
        });
    };

    const handleSaveSync = (formData: FormData) => {
        handleSave(formData);
    };

    const handleStatusChangeSync = (id: number, status: string) => {
        handleStatusChange(id, status);
    };

    const handleDeleteSync = (id: number) => {
        handleDelete(id, () => setSelectedSignupId(null));
    };

    const handleDeleteSelectedSync = () => {
        if (selectedSignup) {
            handleDelete(selectedSignup.id, () => setSelectedSignupId(null));
        }
    };

    const handleResendPaymentEmailSync = (id: number, type: 'deposit' | 'final') => {
        handleResendPaymentEmail(id, type);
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

    return (
        <Stack gap="lg" w="100%">
            <ReisFilters
                searchQuery={searchQuery}
                onSearchChange={setSearchQuery}
                statusFilter={statusFilter}
                onStatusChange={setStatusFilter}
                roleFilter={roleFilter}
                onRoleChange={setRoleFilter}
                onDownloadCSV={() => { void downloadCSVExport(); }}
                isExporting={isExporting}
                tripId={trip.id}
            />

            <ReisTable
                filteredSignups={filteredSignups}
                selectedSignupId={selectedSignup?.id || null}
                onOpenSignup={openSignup}
                getStatusBadge={getStatusBadge}
                getPaymentStatus={getPaymentStatus}
                actionStates={actionStates}
                sendingEmailTo={sendingEmailTo}
                onStatusChange={handleStatusChangeSync}
                onDelete={handleDeleteSync}
                onResendEmail={handleResendPaymentEmailSync}
                signupActivitiesMap={initialSignupActivities}
                allowFinalPayments={!!trip.allow_final_payments}
                isBusTrip={!!trip.is_bus_trip}
            />

            {mounted && (
                <BeheerReisSignupModalIsland
                    isOpen={!!selectedSignup}
                    isEditing={isEditing}
                    isPending={isPending}
                    selectedSignup={selectedSignup}
                    trip={trip}
                    allTripActivities={allTripActivities}
                    selectedActivities={selectedActivities}
                    sendingEmailTo={sendingEmailTo}
                    formRef={formRef}
                    onClose={() =>
                        isEditing ? setIsEditing(false) : setSelectedSignupId(null)
                    }
                    onToggleEdit={() => setIsEditing(!isEditing)}
                    onDelete={handleDeleteSelectedSync}
                    onSave={handleSaveSync}
                    onToggleActivity={handleToggleActivity}
                    onResendEmail={handleResendPaymentEmailSync}
                />
            )}
        </Stack>
    );
}
