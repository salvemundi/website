'use client';

import GlobalError from '@/components/ui/layout/GlobalError';

export default function MembershipError({
    error,
    reset,
}: {
    error: Error & { digest?: string };
    reset: () => void;
}) {
    return (
        <GlobalError
            error={error}
            reset={reset}
            description="Onze servers konden je lidmaatschapsgegevens niet ophalen. Probeer de pagina te herladen of controleer je internetverbinding."
        />
    );
}
