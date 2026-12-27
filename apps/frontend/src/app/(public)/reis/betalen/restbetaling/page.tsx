import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getParticipantTripGroupsAction, resolvePaymentPageSignup } from '@/server/queries/reis/public-reis.queries';
import ReisPaymentFlowIsland from '@/components/islands/reis/ReisPaymentFlowIsland';
import { TripAccessDenied, TripWaitlisted, TripAlreadyPaid } from '@/components/ui/reis/ReisPaymentStates';
import { PaymentFlowShell } from '@/shared/ui/PaymentFlowShell';
import { evaluatePaymentPageAccess } from '@/lib/reis';

export const metadata: Metadata = {
    title: 'Restbetaling Reis | Salve Mundi',
};

interface PageProps {
    searchParams: Promise<{ id?: string; t?: string; step?: string }>;
}

export default async function RestbetalingPage({ searchParams }: PageProps) {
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
        paymentType: 'final',
        signup,
        trip,
    });

    if (access.action === 'waitlist') {
        return <TripWaitlisted />;
    }

    if (access.action === 'denied') {
        return <TripAccessDenied error={access.error} />;
    }

    const groupsRes =
        signup.deposit_paid === true
            ? await getParticipantTripGroupsAction(signup.id, token)
            : null;
    const groupsData = groupsRes?.success ? groupsRes.data : null;

    if (access.action === 'already_paid') {
        return (
            <TripAlreadyPaid
                tripName={trip.name || 'deze reis'}
                signupId={signup.id}
                token={token}
                groupsData={groupsData}
            />
        );
    }

    return (
        <PaymentFlowShell noContainer>
            <ReisPaymentFlowIsland
                signup={signup}
                trip={trip}
                allActivities={allActivities}
                initialActivitySelections={initialActivitySelections}
                paymentType="final"
                token={token}
                initialGroupsData={groupsData}
                initialStep={params.step === 'groups' ? 'groups' : undefined}
            />
        </PaymentFlowShell>
    );
}
