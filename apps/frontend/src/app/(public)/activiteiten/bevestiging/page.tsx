import { notFound } from 'next/navigation';
import { ActivityConfirmationClient } from '@/components/islands/activiteiten/ActivityConfirmationClient';
import { type ActivitySignupData } from '@/components/islands/activiteiten/confirmation/StatusPaidActivity';
import { getEnrichedSession } from '@/server/auth/auth-utils';
import { getSignupStatus } from '@/server/actions/events/activiteiten/activiteiten-status.actions';

interface PageProps {
    searchParams: Promise<{ id?: string; transaction_id?: string; t?: string }>;
}

export default async function ActiviteitenConfirmationPage({ searchParams }: PageProps) {
    const { id, transaction_id, t } = await searchParams;

    if (!id && !transaction_id && !t) notFound();

    const session = await getEnrichedSession();
    const initialStatusRes = await getSignupStatus(id, transaction_id || t);

    return (
        <ActivityConfirmationClient
            initialId={id}
            initialTransactionId={transaction_id || t}
            isLoggedIn={Boolean(session?.user)}
            initialStatus={initialStatusRes.status}
            initialData={(initialStatusRes.signup as ActivitySignupData | undefined) ?? null}
        />
    );
}
