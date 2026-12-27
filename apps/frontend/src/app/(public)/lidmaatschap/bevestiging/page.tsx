import { notFound } from 'next/navigation';
import { PaymentConfirmationView } from '@/shared/ui/PaymentConfirmationView';
import { getTransactionStatusAction } from '@/server/actions/profile/membership.actions';

interface PageProps {
    searchParams: Promise<{ id?: string; transaction_id?: string; t?: string; type?: string }>;
}

export default async function LidmaatschapConfirmationPage({ searchParams }: PageProps) {
    const { id, transaction_id, t, type } = await searchParams;
    const identifier = t || transaction_id || id;

    if (!identifier) notFound();

    const initialStatusRes = await getTransactionStatusAction(identifier);
    const isRenewal = type === 'renewal';

    return (
        <PaymentConfirmationView
            pageHeading="Lidmaatschap Bevestiging"
            initialStatus={initialStatusRes.status}
            pollAction={getTransactionStatusAction.bind(null, identifier)}
            backHref="/"
            backLabel="Terug naar Home"
            paidTitle={isRenewal ? 'Lidmaatschap verlengd' : 'Welkom bij Salve Mundi'}
            paidDescription={
                isRenewal
                    ? 'Bedankt voor je verlenging. Je lidmaatschap is succesvol bijgewerkt.'
                    : 'Je inschrijving is gelukt. We sturen je een bevestiging en je accountgegevens per e-mail.'
            }
            primaryPaidAction={{ href: '/profiel', label: 'Naar mijn account' }}
            retryHref="/lidmaatschap"
            retryLabel="Opnieuw proberen"
        />
    );
}
