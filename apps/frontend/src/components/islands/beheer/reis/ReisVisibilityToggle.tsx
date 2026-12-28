'use client';

import { useState, useTransition, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Badge } from '@mantine/core';
import BeheerVisibilityToggle from '@/components/ui/beheer/BeheerVisibilityToggle';
import { useBeheerToast } from '@/hooks/use-beheer-toast';
import { toggleReisVisibility } from '@/server/actions/beheer/reis/beheer-reis-core.actions';

interface Props {
    initialVisible: boolean;
    canToggle: boolean;
    showReadOnlyBadge?: boolean;
}

export default function ReisVisibilityToggle({
    initialVisible,
    canToggle,
    showReadOnlyBadge = false,
}: Props) {
    const router = useRouter();
    const [isVisible, setIsVisible] = useState(initialVisible);
    const [isPending, startTransition] = useTransition();
    const { showToast } = useBeheerToast();

    useEffect(() => {
        setIsVisible(initialVisible);
    }, [initialVisible]);

    const handleToggle = () => {
        if (!canToggle) return;
        startTransition(async () => {
            try {
                const res = await toggleReisVisibility();
                if (res.success) {
                    setIsVisible(res.show ?? false);
                    showToast(`Reis is nu ${res.show ? 'zichtbaar' : 'verborgen'}`, 'success');
                    router.refresh();
                } else {
                    showToast(res.error || 'Bijwerken mislukt', 'error');
                }
            } catch {
                showToast('Er is een onverwachte fout opgetreden', 'error');
            }
        });
    };

    if (!canToggle) {
        if (!showReadOnlyBadge) return null;
        return (
            <Badge variant="light" color={isVisible ? 'success' : 'accent'} size="md">
                Publieke pagina: {isVisible ? 'Zichtbaar' : 'Verborgen'}
            </Badge>
        );
    }

    return (
        <BeheerVisibilityToggle
            isVisible={isVisible}
            onToggle={handleToggle}
            isPending={isPending}
        />
    );
}
