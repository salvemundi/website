import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { resolvePaymentPageSignup } from '@/server/queries/reis/public-reis.queries';
import ReisPaymentFlowIsland from '@/components/islands/reis/ReisPaymentFlowIsland';
import { TripAccessDenied, TripWaitlisted } from '@/components/ui/reis/ReisPaymentStates';
import { PaymentFlowShell } from '@/shared/ui/PaymentFlowShell';
import { evaluatePaymentPageAccess } from '@/lib/reis';

export const metadata: Metadata = {
    title: 'Aanbetaling Reis | Salve Mundi',
};

interface PageProps {
    searchParams: Promise<{ id?: string; t?: string }>;
}

export default async function AanbetalingPage({ searchParams }: PageProps) {
    const params = await searchParams;
    const hasIdParam = params.id !== undefined && params.id.trim() !== '';
    const signupId = hasIdParam ? Number(params.id) : null;
    const token = params.t;

    if (hasIdParam && (!Number.isInteger(signupId) || (signupId ?? 0) <= 0)) {
        return notFound();
    }

    const res = await resolvePaymentPageSignup(signupId, token);

    if (!res.success) {
        return <TripAccessDenied error={res.error} />;
    }

    const { signup, trip, allActivities, initialActivitySelections } = res.data;
    const access = evaluatePaymentPageAccess({
        paymentType: 'deposit',
        signup,
        trip,
    });

    if (access.action === 'waitlist') {
        return <TripWaitlisted />;
    }

    if (access.action === 'denied') {
        return <TripAccessDenied error={access.error} />;
    }

    if (access.action === 'redirect_final') {
        const redirectHref =
            hasIdParam || token
                ? `/reis/betalen/restbetaling?id=${signup.id}${token ? `&t=${encodeURIComponent(token)}` : ''}`
                : '/reis/betalen/restbetaling';
        redirect(redirectHref);
    }

    return (
        <PaymentFlowShell noContainer>
            <ReisPaymentFlowIsland
                signup={signup}
                trip={trip}
                allActivities={allActivities}
                initialActivitySelections={initialActivitySelections}
                paymentType="deposit"
                token={token}
            />
        </PaymentFlowShell>
    );
}
