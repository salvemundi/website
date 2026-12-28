import { notFound } from 'next/navigation';
import { PaymentConfirmationView } from '@/shared/ui/PaymentConfirmationView';
import { KroegentochtConfirmationClient } from '@/components/islands/kroegentocht/KroegentochtConfirmationClient';
import { getPaymentStatusAction } from '@/server/actions/finance/payment-status.actions';

interface PageProps {
    searchParams: Promise<{ id?: string; transaction_id?: string; t?: string }>;
}

export default async function KroegentochtConfirmationPage({ searchParams }: PageProps) {
    const { id, transaction_id, t } = await searchParams;

    if (!id && !transaction_id && !t) notFound();

    const token = transaction_id || t;
    if (!token) {
        return (
            <PaymentConfirmationView
                pageHeading="Bevestiging Betaling Kroegentocht"
                initialStatus="error"
                errorReason="invalid_reference"
                backHref="/kroegentocht"
                backLabel="Terug naar Kroegentocht"
            />
        );
    }

    const statusRes = await getPaymentStatusAction(token);

    return (
        <KroegentochtConfirmationClient
            signupId={id ? Number(id) : undefined}
            token={token}
            initialStatus={statusRes.status}
        />
    );
}
