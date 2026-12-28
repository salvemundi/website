'use client';

import { useState, useMemo, useTransition } from 'react';
import { Stack } from '@mantine/core';
import { triggerCsvDownload } from '@/lib/utils/export';
import { sendMembershipReminderAction } from '@/server/actions/beheer/leden/beheer-leden-membership.actions';
import { exportLedenCsvAction } from '@/server/actions/beheer/leden/beheer-leden-export.actions';
import { useGuardAccess } from '@/components/ui/beheer/BeheerGuardClient';
import LedenFilters from './LedenFilters';
import { useBeheerToast } from '@/hooks/use-beheer-toast';
import LedenTable from './LedenTable';
import type { BeheerMember } from '@salvemundi/validations';
import { isActiveMember } from '@salvemundi/validations/client';
import { safeConsoleError } from '@/shared/lib/logger';

export type Member = BeheerMember;

interface LedenOverzichtIslandProps {
    initialMembers?: Member[];
}

const formatDate = (dateString: string | null | undefined) => {
    if (!dateString) return 'Onbekend';
    try {
        const d = new Date(dateString);
        if (isNaN(d.getTime())) return 'Onbekend';
        return new Intl.DateTimeFormat('nl-NL', {
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
        }).format(d);
    } catch (error) {
        safeConsoleError('[LedenOverzichtIsland.tsx][formatDate] ', error);
        return 'Onbekend';
    }
};

export default function LedenOverzichtIsland({
    initialMembers = [],
}: LedenOverzichtIslandProps) {
    const { showToast } = useBeheerToast();
    const { canExport } = useGuardAccess();
    const [isPending] = useTransition();
    const [searchQuery, setSearchQuery] = useState('');
    const [isSendingReminder, setIsSendingReminder] = useState(false);
    const [isExporting, setIsExporting] = useState(false);
    const [activeTab, setActiveTab] = useState<'active' | 'inactive'>('active');

    const members = initialMembers;

    const filteredMembers = useMemo(() => {
        return members.filter((m) => {
            const active = isActiveMember(m);
            const matchesTab = activeTab === 'active' ? active : !active;

            if (!searchQuery) return matchesTab;

            const searchLower = searchQuery.toLowerCase();
            const fullName = `${m.first_name} ${m.last_name}`.toLowerCase();
            const email = (m.email || '').toLowerCase();

            return matchesTab && (fullName.includes(searchLower) || email.includes(searchLower));
        });
    }, [members, activeTab, searchQuery]);

    const handleSendReminder = () => {
        if (!confirm('Herinnering sturen naar alle leden (binnen 30 dagen verlenging)?')) return;

        setIsSendingReminder(true);
        void (async () => {
            try {
                const res = await sendMembershipReminderAction(30);
                if (res.success) {
                    showToast(
                        res.count === 0
                            ? 'Geen leden gevonden.'
                            : `Herinnering verstuurd naar ${res.count} leden!`,
                        'success'
                    );
                } else {
                    showToast(res.error || 'Fout bij versturen', 'error');
                }
            } catch (error) {
                safeConsoleError('[LedenOverzichtIsland.tsx][LedenOverzichtIsland] ', error);
                showToast('Er is een onverwachte fout opgetreden', 'error');
            } finally {
                setIsSendingReminder(false);
            }
        })();
    };

    const exportToCSV = async () => {
        if (!canExport || isExporting) return;
        setIsExporting(true);
        try {
            const res = await exportLedenCsvAction({ activeTab, searchQuery });
            if (!res.success) {
                showToast(res.error || 'Exporteren mislukt.', 'error');
                return;
            }
            if (res.rowCount === 0) {
                showToast('Geen leden om te exporteren.', 'info');
                return;
            }
            triggerCsvDownload(res.csv, res.filename);
        } catch {
            showToast('Exporteren mislukt.', 'error');
        } finally {
            setIsExporting(false);
        }
    };

    return (
        <Stack gap="lg" w="100%">
            <LedenFilters
                searchQuery={searchQuery}
                onSearchChange={setSearchQuery}
                activeTab={activeTab}
                onTabChange={setActiveTab}
                isPending={isPending}
                onExport={canExport ? () => { void exportToCSV(); } : undefined}
                isExporting={isExporting}
                onReminder={handleSendReminder}
                isSendingReminder={isSendingReminder}
            />

            <LedenTable
                members={filteredMembers}
                formatDate={formatDate}
                isMembershipActive={isActiveMember}
            />
        </Stack>
    );
}
