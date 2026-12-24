'use client';

import { useState, useEffect, useMemo } from 'react';
import { Center, Grid, Stack, Tabs } from '@mantine/core';
import {
    sendBulkTripEmail,
    sendBulkPaymentEmails,
} from '@/server/actions/beheer/reis/beheer-reis-mail.actions';
import type { TripSignupForMailRow } from '@/server/queries/reis/beheer-reis.queries';
import { useBeheerToast } from '@/hooks/use-beheer-toast';
import { ConfirmModal } from '@/shared/ui/ConfirmModal';
import MailFilters from '@/components/beheer/reis/MailFilters';
import MailEditor from '@/components/beheer/reis/MailEditor';

interface ReisMailIslandProps {
    tripId: number;
    initialSignups: TripSignupForMailRow[];
}

export default function ReisMailIsland({
    tripId,
    initialSignups,
}: ReisMailIslandProps) {
    const { showToast } = useBeheerToast();
    const [signups, setSignups] = useState<TripSignupForMailRow[]>(initialSignups);
    const [sending, setSending] = useState(false);
    const [confirmOpen, setConfirmOpen] = useState(false);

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
    }, [initialSignups]);

    const filteredRecipients = useMemo(() => {
        return signups.filter((s) => {
            const matchesSearch = `${s.first_name ?? ''} ${s.last_name ?? ''} ${s.email ?? ''}`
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
                        ? Boolean(s.deposit_paid) && !s.full_payment_paid
                        : filterPayment === 'full_paid'
                          ? Boolean(s.full_payment_paid)
                          : true;

            return matchesSearch && matchesStatus && matchesRole && matchesPayment;
        });
    }, [signups, searchTerm, filterStatus, filterRole, filterPayment]);

    const handleConfirmSend = async () => {
        if (filteredRecipients.length === 0) return;

        setSending(true);
        try {
            if (emailType === 'custom') {
                const validRecipients = filteredRecipients
                    .filter((r): r is TripSignupForMailRow & { email: string } => Boolean(r.email))
                    .map((r) => ({
                        email: r.email,
                        name: `${r.first_name ?? ''} ${r.last_name ?? ''}`.trim() || r.email,
                    }));

                const res = await sendBulkTripEmail({
                    tripId,
                    recipients: validRecipients,
                    subject,
                    message,
                });
                setConfirmOpen(false);
                if (res.success) {
                    const count = res.queuedCount ?? validRecipients.length;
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
                    tripId,
                    filteredRecipients.map((r) => r.id),
                    emailType === 'deposit_request' ? 'deposit' : 'final'
                );
                setConfirmOpen(false);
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
            setConfirmOpen(false);
            showToast('Er is een onverwachte fout opgetreden', 'error');
        } finally {
            setSending(false);
        }
    };

    const confirmMessage =
        emailType === 'custom'
            ? `Weet je zeker dat je deze e-mail wilt sturen naar ${filteredRecipients.length} deelnemers?`
            : `Weet je zeker dat je een ${emailType === 'deposit_request' ? 'aanbetalings' : 'restbetalings'}verzoek wilt sturen naar ${filteredRecipients.length} deelnemers?`;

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
                        if (filteredRecipients.length > 0) {
                            setConfirmOpen(true);
                        }
                    }}
                    filteredCount={filteredRecipients.length}
                />
            </Grid>

            <ConfirmModal
                opened={confirmOpen}
                onClose={() => setConfirmOpen(false)}
                onConfirm={() => {
                    void handleConfirmSend();
                }}
                title="E-mails verzenden"
                message={confirmMessage}
                confirmLabel="Verzenden"
                confirmColor="brand"
                loading={sending}
            />
        </Stack>
    );
}
