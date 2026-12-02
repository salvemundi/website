'use client';

import { Anchor, Box } from '@mantine/core';
import { useAuth } from '@/features/auth/providers/auth-provider';

export function FooterWhatsAppLink() {
    const { isAuthenticated } = useAuth();

    if (!isAuthenticated) return null;

    return (
        <Box>
            <Anchor
                href="https://wa.me/31624827777"
                target="_blank"
                rel="noopener noreferrer"
                size="sm"
                c="dimmed"
                underline="never"
                mod={{ 'footer-link': true }}
            >
                WhatsApp
            </Anchor>
        </Box>
    );
}
