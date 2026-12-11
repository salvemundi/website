import BeheerGuard from '@/components/ui/beheer/BeheerGuard';
import type { ReactNode } from 'react';

export default function FotografenBeheerLayout({ children }: { children: ReactNode }) {
    return (
        <BeheerGuard
            feature="camera"
            title="Fotografen"
            description="Je hebt geen rechten om het fotografen-beheer te bekijken."
        >
            {children}
        </BeheerGuard>
    );
}
