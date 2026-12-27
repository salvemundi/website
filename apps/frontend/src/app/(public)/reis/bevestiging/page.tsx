import type { Metadata } from 'next';
import { PaymentConfirmationView } from '@/shared/ui/PaymentConfirmationView';
import { getPaymentStatusAction } from '@/server/actions/finance/payment-status.actions';

export const metadata: Metadata = {
    title: 'Bevestiging Betaling | Salve Mundi',
};

interface PageProps {
    searchParams: Promise<{ id?: string; t?: string; tr?: string }>;
}

export default async function TripConfirmationPage({ searchParams }: PageProps) {
    const params = await searchParams;
    const token = params.tr || params.t;

    if (!token) {
        return (
            <PaymentConfirmationView
                pageHeading="Bevestiging Betaling Reis"
                initialStatus="error"
                errorReason="invalid_reference"
                backHref="/reis"
                backLabel="Terug naar reis"
            />
        );
    }

    const statusRes = await getPaymentStatusAction(token);

    return (
        <PaymentConfirmationView
            pageHeading="Bevestiging Betaling Reis"
            initialStatus={statusRes.status}
            token={token}
            backHref="/reis"
            backLabel="Terug naar reis"
            showTopBackButton
        />
    );
}
