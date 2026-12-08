'use client';

import { Anchor, Box } from '@mantine/core';
import { useAuth } from '@/features/auth/providers/auth-provider';

interface FooterWhatsAppLinkProps {
    initialIsAuthenticated?: boolean;
}

export function FooterWhatsAppLink({ initialIsAuthenticated = false }: FooterWhatsAppLinkProps) {
    const { isAuthenticated: clientIsAuthenticated, isPending } = useAuth();
    const isAuthenticated = isPending ? initialIsAuthenticated : clientIsAuthenticated;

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
