import type { Metadata } from 'next';
import { PaymentConfirmationView } from '@/shared/ui/PaymentConfirmationView';
import { WebshopConfirmationClient } from '@/components/islands/webshop/WebshopConfirmationClient';
import { getWebshopPreorderStatusAction } from '@/server/actions/public/webshop-checkout.actions';

export const metadata: Metadata = {
    title: 'Bestelstatus | Webshop | Salve Mundi',
};

interface PageProps {
    searchParams: Promise<{ preorder?: string; token?: string; t?: string }>;
}

export default async function WebshopBevestigingPage({ searchParams }: PageProps) {
    const params = await searchParams;
    const preorderId = params.preorder ? Number(params.preorder) : NaN;

    if (!params.preorder || !Number.isInteger(preorderId) || preorderId <= 0) {
        return (
            <PaymentConfirmationView
                pageHeading="Bestelstatus Webshop"
                initialStatus="error"
                errorReason="invalid_reference"
                backHref="/merch"
                backLabel="Terug naar merch"
            />
        );
    }

    const result = await getWebshopPreorderStatusAction(preorderId, params.token, params.t);

    if (result.status === 'unauthorized') {
        return (
            <PaymentConfirmationView
                pageHeading="Bestelstatus Webshop"
                initialStatus="unauthorized"
                errorReason="unauthorized"
                backHref="/merch"
                backLabel="Terug naar merch"
            />
        );
    }

    if (!result.preorder) {
        return (
            <PaymentConfirmationView
                pageHeading="Bestelstatus Webshop"
                initialStatus="error"
                errorReason="not_found"
                backHref="/merch"
                backLabel="Terug naar merch"
            />
        );
    }

    return (
        <WebshopConfirmationClient
            preorderId={preorderId}
            accessToken={params.token}
            transactionToken={params.t}
            initialStatus={result.status}
            initialPreorder={result.preorder}
        />
    );
}
