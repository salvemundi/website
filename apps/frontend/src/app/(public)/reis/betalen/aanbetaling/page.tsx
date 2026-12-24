import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { getTripSignupByToken } from '@/server/queries/reis/public-reis.queries';
import ReisPaymentFlowIsland from '@/components/islands/reis/ReisPaymentFlowIsland';
import { TripAccessDenied, TripWaitlisted } from '@/components/ui/reis/ReisPaymentStates';
import PublicPageShell from '@/components/ui/layout/PublicPageShell';
import { evaluatePaymentPageAccess } from '@/lib/reis';

export const metadata: Metadata = {
    title: 'Aanbetaling Reis | Salve Mundi',
};

interface PageProps {
    searchParams: Promise<{ id?: string; t?: string }>;
}

export default async function AanbetalingPage({ searchParams }: PageProps) {
    const params = await searchParams;
    const signupId = params.id ? parseInt(params.id, 10) : null;
    const token = params.t;

    if (!signupId || Number.isNaN(signupId) || signupId <= 0) return notFound();

    const res = await getTripSignupByToken(signupId, token);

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
        redirect(`/reis/betalen/restbetaling?id=${signupId}${token ? `&t=${encodeURIComponent(token)}` : ''}`);
    }

    return (
        <PublicPageShell>
            <ReisPaymentFlowIsland
                signup={signup}
                trip={trip}
                allActivities={allActivities}
                initialActivitySelections={initialActivitySelections}
                paymentType="deposit"
                token={token}
            />
        </PublicPageShell>
    );
}
