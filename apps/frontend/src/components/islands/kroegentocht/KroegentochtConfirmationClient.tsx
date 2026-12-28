'use client';

import { useCallback, useState } from 'react';
import { PaymentConfirmationView } from '@/shared/ui/PaymentConfirmationView';
import { KroegentochtClaimTicketsPopup } from '@/components/islands/kroegentocht/KroegentochtTicketLinks';
import type { PaymentStatus } from '@/shared/lib/payment-status';

interface KroegentochtConfirmationClientProps {
    signupId?: number;
    token: string;
    initialStatus: PaymentStatus;
}

export function KroegentochtConfirmationClient({
    signupId,
    token,
    initialStatus,
}: KroegentochtConfirmationClientProps) {
    const [isPaid, setIsPaid] = useState(initialStatus === 'paid');

    const handlePaid = useCallback(() => {
        setIsPaid(true);
    }, []);

    return (
        <PaymentConfirmationView
            pageHeading="Bevestiging Betaling Kroegentocht"
            initialStatus={initialStatus}
            token={token}
            backHref="/kroegentocht"
            backLabel="Terug naar Kroegentocht"
            paidDescription="Je betaling voor de kroegentocht is succesvol verwerkt. Je ontvangt binnen enkele minuten een bevestiging en je tickets in je e-mail."
            onPaid={handlePaid}
            extraContent={
                <KroegentochtClaimTicketsPopup
                    signupId={signupId}
                    token={token}
                    isPaid={isPaid}
                />
            }
        />
    );
}
