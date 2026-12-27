'use client';

import { useCallback, type ReactNode } from 'react';
import Link from 'next/link';
import { CheckCircle2, Clock, RefreshCw, XCircle } from 'lucide-react';
import {
    Button,
    Card,
    Center,
    Group,
    Loader,
    Stack,
    Text,
    ThemeIcon,
    Title,
    VisuallyHidden,
    type MantineSize,
} from '@mantine/core';
import BackButton from '@/components/ui/BackButton';
import { PaymentFlowShell } from '@/shared/ui/PaymentFlowShell';
import { getPaymentStatusAction } from '@/server/actions/finance/payment-status.actions';
import { usePaymentStatusPolling } from '@/hooks/use-payment-status-polling';
import type {
    PaymentErrorReason,
    PaymentPollingStatus,
    PaymentStatus,
} from '@/shared/lib/payment-status';

interface ConfirmationCopy {
    title: string;
    description: string;
}

function getDefaultStatusCopy(
    status: PaymentPollingStatus,
    errorReason?: PaymentErrorReason
): ConfirmationCopy {
    if (errorReason === 'invalid_reference') {
        return {
            title: 'Ongeldige betaalreferentie',
            description:
                'We kunnen de status van deze betaling niet controleren zonder geldige betaalreferentie.',
        };
    }
    if (errorReason === 'not_found') {
        return {
            title: 'Gegevens niet gevonden',
            description:
                'Deze betaling of bestelling bestaat niet (meer) of kon niet worden opgehaald.',
        };
    }
    if (errorReason === 'unauthorized' || status === 'unauthorized') {
        return {
            title: 'Geen toegang',
            description:
                'Je hebt geen toegang om de status van deze betaling te bekijken. Log in met het account waarmee je hebt betaald.',
        };
    }

    switch (status) {
        case 'paid':
            return {
                title: 'Betaling geslaagd',
                description:
                    'Je betaling is succesvol verwerkt. Je ontvangt binnen enkele minuten een bevestiging per e-mail.',
            };
        case 'open':
            return {
                title: 'Betaling verwerken',
                description:
                    'We wachten op de bevestiging van de bank. Dit duurt meestal enkele seconden.',
            };
        case 'timeout':
            return {
                title: 'Status nog niet bevestigd',
                description:
                    'Het duurt langer dan normaal om je betaling te verifiëren. Controleer je bank-app of klik hieronder om opnieuw te checken.',
            };
        case 'canceled':
            return {
                title: 'Betaling geannuleerd',
                description:
                    'De betaling is geannuleerd. Er is geen bedrag definitief afgeschreven.',
            };
        case 'expired':
            return {
                title: 'Betaling verlopen',
                description:
                    'De betaallink is verlopen voordat de betaling was afgerond. Er is geen bedrag definitief afgeschreven.',
            };
        case 'failed':
            return {
                title: 'Betaling niet afgerond',
                description:
                    'De betaling is mislukt. Er is geen bedrag definitief afgeschreven.',
            };
        case 'error':
            return {
                title: 'Status niet beschikbaar',
                description:
                    'We konden de status van je betaling op dit moment niet ophalen. Probeer het opnieuw.',
            };
    }
}

export interface PaymentConfirmationViewProps {
    pageHeading: string;
    initialStatus: PaymentStatus;
    errorReason?: PaymentErrorReason;
    token?: string;
    poll?: () => Promise<PaymentStatus>;
    pollAction?: () => Promise<{ status: PaymentStatus }>;
    backHref: string;
    backLabel: string;
    showTopBackButton?: boolean;
    containerSize?: MantineSize | (string & {}) | number;
    paidTitle?: string;
    paidDescription?: string;
    paidContent?: ReactNode;
    summaryContent?: ReactNode;
    paidActions?: ReactNode;
    primaryPaidAction?: { href: string; label: string };
    pendingTitle?: string;
    pendingDescription?: string;
    pendingActions?: ReactNode;
    retryHref?: string;
    retryLabel?: string;
    failedActions?: ReactNode;
    extraContent?: ReactNode;
    onPaid?: () => void;
    onStatusChange?: (status: PaymentPollingStatus) => void;
}

export function PaymentConfirmationView({
    pageHeading,
    initialStatus,
    errorReason,
    token,
    poll,
    pollAction,
    backHref,
    backLabel,
    showTopBackButton = false,
    containerSize = 'sm',
    paidTitle,
    paidDescription,
    paidContent,
    summaryContent,
    paidActions,
    primaryPaidAction,
    pendingTitle,
    pendingDescription,
    pendingActions,
    retryHref,
    retryLabel = 'Opnieuw proberen',
    failedActions,
    extraContent,
    onPaid,
    onStatusChange,
}: PaymentConfirmationViewProps) {
    const resolvedPoll = useCallback(async (): Promise<PaymentStatus> => {
        if (poll) {
            return poll();
        }
        if (pollAction) {
            const res = await pollAction();
            return res.status;
        }
        if (token) {
            const res = await getPaymentStatusAction(token);
            return res.status;
        }
        return 'error';
    }, [poll, pollAction, token]);

    const hasPollSource = Boolean(poll || pollAction || token);

    const { status, isPolling, recheck } = usePaymentStatusPolling({
        initialStatus,
        poll: hasPollSource ? resolvedPoll : undefined,
        onPaid,
        onStatusChange,
    });

    const isPaid = status === 'paid';
    const isOpen = status === 'open';
    const isTimeout = status === 'timeout';
    const isUnauthorized = status === 'unauthorized' || errorReason === 'unauthorized';

    const defaults = getDefaultStatusCopy(status, isPaid || isOpen || isTimeout ? undefined : errorReason);
    const resolvedTitle = isPaid
        ? (paidTitle ?? defaults.title)
        : isOpen
            ? (pendingTitle ?? defaults.title)
            : defaults.title;
    const resolvedDescription = isPaid
        ? (paidDescription ?? defaults.description)
        : isOpen
            ? (pendingDescription ?? defaults.description)
            : defaults.description;

    return (
        <PaymentFlowShell
            size={containerSize}
            backHref={showTopBackButton ? backHref : undefined}
            backLabel={showTopBackButton ? backLabel : undefined}
        >
            <VisuallyHidden component="h1">{pageHeading}</VisuallyHidden>
            <Center mih="65vh">
                <Card w="100%" padding="xl" withBorder>
                    <Stack align="center" ta="center" gap="lg">
                        {isPaid ? (
                            <>
                                <ThemeIcon size="xl" variant="light" color="success">
                                    <CheckCircle2 size={36} />
                                </ThemeIcon>
                                <Title order={2} c="brand">
                                    {resolvedTitle}
                                </Title>
                                <Text c="dimmed" maw={440}>
                                    {resolvedDescription}
                                </Text>
                                {summaryContent}
                                {paidContent}
                                <Group justify="center" gap="sm" wrap="wrap">
                                    {primaryPaidAction ? (
                                        <Button component={Link} href={primaryPaidAction.href} color="brand">
                                            {primaryPaidAction.label}
                                        </Button>
                                    ) : null}
                                    {paidActions}
                                    <BackButton href={backHref} label={backLabel} />
                                </Group>
                            </>
                        ) : isOpen ? (
                            <>
                                <ThemeIcon size="xl" variant="light" color="brand">
                                    {isPolling ? <Loader size="sm" /> : <Clock size={32} />}
                                </ThemeIcon>
                                <Title order={2} c="brand">
                                    {resolvedTitle}
                                </Title>
                                <Text c="dimmed" maw={440}>
                                    {resolvedDescription}
                                </Text>
                                {summaryContent}
                                <Group justify="center" gap="sm" wrap="wrap">
                                    {pendingActions}
                                    {hasPollSource && !isPolling ? (
                                        <Button
                                            type="button"
                                            variant="light"
                                            leftSection={<RefreshCw size={16} />}
                                            onClick={recheck}
                                        >
                                            Status opnieuw controleren
                                        </Button>
                                    ) : null}
                                    <BackButton href={backHref} label={backLabel} />
                                </Group>
                            </>
                        ) : isTimeout ? (
                            <>
                                <ThemeIcon size="xl" variant="light" color="accent">
                                    <Clock size={32} />
                                </ThemeIcon>
                                <Title order={2} c="brand">
                                    {resolvedTitle}
                                </Title>
                                <Text c="dimmed" maw={440}>
                                    {resolvedDescription}
                                </Text>
                                {summaryContent}
                                <Group justify="center" gap="sm" wrap="wrap">
                                    {hasPollSource ? (
                                        <Button
                                            type="button"
                                            color="brand"
                                            leftSection={<RefreshCw size={16} />}
                                            onClick={recheck}
                                        >
                                            Status opnieuw controleren
                                        </Button>
                                    ) : null}
                                    {pendingActions}
                                    <BackButton href={backHref} label={backLabel} />
                                </Group>
                            </>
                        ) : (
                            <>
                                <ThemeIcon size="xl" variant="light" color="error">
                                    <XCircle size={36} />
                                </ThemeIcon>
                                <Title order={2} c="brand">
                                    {resolvedTitle}
                                </Title>
                                <Text c="dimmed" maw={440}>
                                    {resolvedDescription}
                                </Text>
                                {summaryContent}
                                <Group justify="center" gap="sm" wrap="wrap">
                                    {retryHref && !isUnauthorized ? (
                                        <Button component={Link} href={retryHref} color="brand">
                                            {retryLabel}
                                        </Button>
                                    ) : null}
                                    {hasPollSource && status === 'error' ? (
                                        <Button
                                            type="button"
                                            variant="light"
                                            leftSection={<RefreshCw size={16} />}
                                            onClick={recheck}
                                        >
                                            Status opnieuw controleren
                                        </Button>
                                    ) : null}
                                    {failedActions}
                                    <BackButton href={backHref} label={backLabel} />
                                </Group>
                            </>
                        )}
                    </Stack>
                </Card>
            </Center>
            {extraContent}
        </PaymentFlowShell>
    );
}
