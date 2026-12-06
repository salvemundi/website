import BeheerGuard from '@/components/ui/beheer/BeheerGuard';
import type { ReactNode } from 'react';

export default function ActiviteitenBeheerLayout({ children }: { children: ReactNode }) {
    return (
        <BeheerGuard
            feature="activiteiten"
            title="Activiteiten Beheer"
            description="Je hebt geen rechten om activiteiten te beheren."
        >
            {children}
        </BeheerGuard>
    );
}
