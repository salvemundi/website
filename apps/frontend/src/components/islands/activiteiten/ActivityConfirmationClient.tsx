'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { CreditCard, QrCode } from 'lucide-react';
import { Button, Stack, Text } from '@mantine/core';
import { getSignupStatus } from '@/server/actions/events/status/signup-status.actions';
import { retryActivityPayment } from '@/server/actions/events/status/payment-retry.actions';
import { useBeheerToast } from '@/hooks/use-beheer-toast';
import { PaymentConfirmationView } from '@/shared/ui/PaymentConfirmationView';
import StatusPaidActivity, {
    type ActivitySignupData,
} from '@/components/islands/activiteiten/confirmation/StatusPaidActivity';
import type { PaymentPollingStatus, PaymentStatus } from '@/shared/lib/payment-status';
import { ROUTES } from '@/lib/config/routes';
import { isSafeRedirectUrl } from '@/shared/lib/utils/safe-redirect';

interface ActivityConfirmationClientProps {
    initialId?: string;
    initialTransactionId?: string;
    isLoggedIn: boolean;
    initialStatus: PaymentStatus;
    initialData: ActivitySignupData | null;
}

export function ActivityConfirmationClient({
    initialId,
    initialTransactionId,
    isLoggedIn,
    initialStatus,
    initialData,
}: ActivityConfirmationClientProps) {
    const [signupData, setSignupData] = useState<ActivitySignupData | null>(initialData);
    const [currentStatus, setCurrentStatus] = useState<PaymentPollingStatus>(initialStatus);
    const [isRetrying, setIsRetrying] = useState(false);
    const { showToast } = useBeheerToast();

    const poll = useCallback(async (): Promise<PaymentStatus> => {
        const res = await getSignupStatus(initialId, initialTransactionId);
        if (res.signup) {
            setSignupData(res.signup as ActivitySignupData);
        }
        return res.status;
    }, [initialId, initialTransactionId]);

    const rawCustomUrl =
        signupData?.event?.custom_url ||
        signupData?.event_id?.custom_url ||
        signupData?.custom_url ||
        null;
    const safeCustomUrl = rawCustomUrl && isSafeRedirectUrl(rawCustomUrl) ? rawCustomUrl : null;

    useEffect(() => {
        if (currentStatus !== 'paid' || !safeCustomUrl) return undefined;
        const timeoutId = setTimeout(() => {
            window.location.assign(safeCustomUrl);
        }, 3000);
        return () => clearTimeout(timeoutId);
    }, [currentStatus, safeCustomUrl]);

    const handleRetryPayment = useCallback(async () => {
        const rawSignupId = signupData?.id ?? initialId;
        const numericId = Number(rawSignupId);
        if (!Number.isInteger(numericId) || numericId <= 0) {
            showToast('Geen geldig aanmeldings-ID gevonden.', 'error');
            return;
        }

        setIsRetrying(true);
        try {
            const result = await retryActivityPayment(numericId, initialTransactionId);
            if (result.success && result.checkoutUrl && isSafeRedirectUrl(result.checkoutUrl)) {
                window.location.assign(result.checkoutUrl);
                return;
            }
            showToast(result.error || 'Herbetaling mislukt.', 'error');
        } catch {
            showToast('Er is een fout opgetreden bij het herstarten van de betaling.', 'error');
        } finally {
            setIsRetrying(false);
        }
    }, [signupData?.id, initialId, initialTransactionId, showToast]);

    const retryHref = signupData?.event_id?.id
        ? `/activiteiten/${signupData.event_id.id}`
        : '/activiteiten';

    const paidContent = (
        <Stack gap="md" w="100%">
            {safeCustomUrl ? (
                <Text size="sm" fw={600} c="brand">
                    Je wordt zo automatisch doorgestuurd...
                </Text>
            ) : null}
            <StatusPaidActivity signupData={signupData} />
        </Stack>
    );

    return (
        <PaymentConfirmationView
            pageHeading="Activiteit Bevestiging"
            initialStatus={initialStatus}
            poll={poll}
            containerSize={currentStatus === 'paid' ? 'lg' : 'sm'}
            backHref="/activiteiten"
            backLabel="Terug naar overzicht"
            paidTitle="Aanmelding geslaagd"
            paidDescription="Bedankt! Je ticket is nu beschikbaar."
            paidContent={paidContent}
            paidActions={
                isLoggedIn ? (
                    <Button
                        component={Link}
                        href={ROUTES.MY_TICKETS}
                        color="brand"
                        leftSection={<QrCode size={16} />}
                    >
                        Alle tickets
                    </Button>
                ) : null
            }
            pendingActions={
                <Button
                    type="button"
                    color="brand"
                    loading={isRetrying}
                    leftSection={<CreditCard size={16} />}
                    onClick={() => {
                        void handleRetryPayment();
                    }}
                >
                    Betaal nu
                </Button>
            }
            retryHref={retryHref}
            retryLabel="Opnieuw proberen"
            onStatusChange={setCurrentStatus}
        />
    );
}
