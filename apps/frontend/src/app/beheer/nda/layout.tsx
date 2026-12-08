import BeheerGuard from '@/components/ui/beheer/BeheerGuard';
import type { ReactNode } from 'react';

export default function NdaBeheerLayout({ children }: { children: ReactNode }) {
    return (
        <BeheerGuard
            feature="nda"
            title="NDA Beheer"
            description="Je hebt geen rechten om NDA's te beheren."
        >
            {children}
        </BeheerGuard>
    );
}
