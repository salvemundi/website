import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Box } from '@mantine/core';
import { getTripSignupByToken } from '@/server/actions/events/reis/reis-payment.actions';
import { getParticipantTripGroupsAction } from '@/server/actions/events/reis/reis-groups.actions';
import ReisPaymentFlowIsland from '@/components/islands/reis/ReisPaymentFlowIsland';
import { TripAccessDenied, TripWaitlisted, TripAlreadyPaid } from '@/components/ui/reis/ReisPaymentStates';

export const metadata: Metadata = {
    title: 'Restbetaling Reis | Salve Mundi'
};

interface PageProps {
    searchParams: Promise<{ id?: string; t?: string; step?: string }>;
}

export default async function RestbetalingPage({ searchParams }: PageProps) {
    const params = await searchParams;
    const signupId = params.id ? parseInt(params.id, 10) : null;
    const token = params.t;

    if (!signupId || Number.isNaN(signupId)) return notFound();

    const res = await getTripSignupByToken(signupId, token);

    if (!res.success) {
        return <TripAccessDenied error={res.error} />;
    }

    const { signup, trip, allActivities, selectedActivities } = res.data;

    if (signup.status === 'waitlist') {
        return <TripWaitlisted />;
    }

    if (signup.status === 'cancelled') {
        return <TripAccessDenied error="Je aanmelding voor deze reis is geannuleerd." />;
    }

    const groupsRes = signup.deposit_paid === true
        ? await getParticipantTripGroupsAction(signupId, token)
        : null;
    const groupsData = groupsRes?.success ? groupsRes.data : null;

    if (signup.full_payment_paid) {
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
        <Box w="100%">
            <ReisPaymentFlowIsland
                signup={signup}
                trip={trip}
                allActivities={allActivities}
                selectedActivities={selectedActivities}
                paymentType="final"
                token={token}
                initialGroupsData={groupsData}
                initialStep={params.step === 'groups' ? 'groups' : undefined}
            />
        </Box>
    );
}
