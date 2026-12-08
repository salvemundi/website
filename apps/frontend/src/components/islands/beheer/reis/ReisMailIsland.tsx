'use client';

import { useState, useEffect, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { Center, Grid, Stack, Tabs } from '@mantine/core';
import {
    sendBulkTripEmail,
    sendBulkPaymentEmails,
} from '@/server/actions/beheer/reis/beheer-reis-mail.actions';
import type { Trip, TripSignup } from '@salvemundi/validations';
import { useBeheerToast } from '@/hooks/use-beheer-toast';
import MailFilters from '@/components/beheer/reis/MailFilters';
import MailEditor from '@/components/beheer/reis/MailEditor';

interface ReisMailIslandProps {
    trips: Trip[];
    initialSignups: TripSignup[];
    initialSelectedTripId: number;
}

export default function ReisMailIsland({
    trips,
    initialSignups,
    initialSelectedTripId,
}: ReisMailIslandProps) {
    const router = useRouter();
    const { showToast } = useBeheerToast();
    const [selectedTripId, setSelectedTripId] = useState<number>(initialSelectedTripId);
    const [signups, setSignups] = useState<TripSignup[]>(initialSignups);
    const [sending, setSending] = useState(false);

    const [filterStatus, setFilterStatus] = useState<string>('all');
    const [filterRole, setFilterRole] = useState<string>('all');
    const [filterPayment, setFilterPayment] = useState<string>('all');
    const [searchTerm, setSearchTerm] = useState('');

    const [emailType, setEmailType] = useState<'custom' | 'deposit_request' | 'final_request'>(
        'custom'
    );
    const [subject, setSubject] = useState('');
    const [message, setMessage] = useState('');

    useEffect(() => {
        setSignups(initialSignups);
        setSelectedTripId(initialSelectedTripId);
    }, [initialSignups, initialSelectedTripId]);

    const handleTripChange = (id: number) => {
        router.push(`/beheer/reis/mail?tripId=${id}`);
    };

    const filteredRecipients = useMemo(() => {
        return signups.filter((s) => {
            const matchesSearch = `${s.first_name} ${s.last_name} ${s.email}`
                .toLowerCase()
                .includes(searchTerm.toLowerCase());
            const matchesStatus = filterStatus === 'all' || s.status === filterStatus;
            const matchesRole = filterRole === 'all' || s.role === filterRole;
            const matchesPayment =
                filterPayment === 'all'
                    ? true
                    : filterPayment === 'unpaid'
                      ? !s.deposit_paid && !s.full_payment_paid
                      : filterPayment === 'deposit_paid'
                        ? s.deposit_paid && !s.full_payment_paid
                        : filterPayment === 'full_paid'
                          ? s.full_payment_paid
                          : true;

            return matchesSearch && matchesStatus && matchesRole && matchesPayment;
        });
    }, [signups, searchTerm, filterStatus, filterRole, filterPayment]);

    const handleSend = async () => {
        if (filteredRecipients.length === 0) return;

        const confirmMsg =
            emailType === 'custom'
                ? `Weet je zeker dat je deze email wilt sturen naar ${filteredRecipients.length} deelnemers?`
                : `Weet je zeker dat je een ${emailType === 'deposit_request' ? 'aanbetaling' : 'restbetaling'} verzoek wilt sturen naar ${filteredRecipients.length} deelnemers?`;

        if (!confirm(confirmMsg)) return;

        setSending(true);

        try {
            if (emailType === 'custom') {
                const res = await sendBulkTripEmail({
                    tripId: selectedTripId,
                    recipients: filteredRecipients.map((r) => ({
                        email: r.email,
                        name: `${r.first_name} ${r.last_name}`,
                    })),
                    subject,
                    message,
                });
                if (res.success) {
                    const count = res.queuedCount ?? filteredRecipients.length;
                    showToast(
                        `E-mails voor ${count} deelnemer${count === 1 ? '' : 's'} zijn in de wachtrij gezet voor verzending.`,
                        'success'
                    );
                    setSubject('');
                    setMessage('');
                } else {
                    showToast(res.error || 'Fout bij het verzenden', 'error');
                }
            } else {
                const res = await sendBulkPaymentEmails(
                    selectedTripId,
                    filteredRecipients.map((r) => r.id),
                    emailType === 'deposit_request' ? 'deposit' : 'final'
                );
                if (res.success) {
                    showToast(
                        `${filteredRecipients.length} betalingsverzoeken succesvol verstuurd!`,
                        'success'
                    );
                } else {
                    const errors = res.errors ?? [];
                    const errorMsg =
                        errors.length > 0
                            ? errors.length === 1
                                ? errors[0]
                                : `${errors.length} verzoeken mislukt. Eerste fout: ${errors[0]}`
                            : res.error ||
                              `Verzenden voltooid: ${res.successCount || 0} gelukt, ${res.failCount || 0} mislukt.`;
                    showToast(errorMsg, 'error');
                }
            }
        } catch {
            showToast('Er is een onverwachte fout opgetreden', 'error');
        } finally {
            setSending(false);
        }
    };

    return (
        <Stack gap="xl" w="100%">
            <Center>
                <Tabs
                    value={emailType}
                    onChange={(val) =>
                        setEmailType((val as typeof emailType | null) ?? 'custom')
                    }
                >
                    <Tabs.List>
                        <Tabs.Tab value="custom">Eigen bericht</Tabs.Tab>
                        <Tabs.Tab value="deposit_request">Aanbetaling</Tabs.Tab>
                        <Tabs.Tab value="final_request">Restbetaling</Tabs.Tab>
                    </Tabs.List>
                </Tabs>
            </Center>

            <Grid gap="xl">
                <MailFilters
                    trips={trips}
                    selectedTripId={selectedTripId}
                    onTripChange={handleTripChange}
                    filterStatus={filterStatus}
                    setFilterStatus={setFilterStatus}
                    filterRole={filterRole}
                    setFilterRole={setFilterRole}
                    filterPayment={filterPayment}
                    setFilterPayment={setFilterPayment}
                    searchTerm={searchTerm}
                    setSearchTerm={setSearchTerm}
                    filteredCount={filteredRecipients.length}
                    filteredRecipients={filteredRecipients}
                />

                <MailEditor
                    emailType={emailType}
                    subject={subject}
                    setSubject={setSubject}
                    message={message}
                    setMessage={setMessage}
                    sending={sending}
                    onSend={() => {
                        void handleSend();
                    }}
                    filteredCount={filteredRecipients.length}
                />
            </Grid>
        </Stack>
    );
}
