'use client';

import React, { useState, useEffect, useRef } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Box, Flex } from '@mantine/core';
import { authClient } from '@/lib/auth';
import { safeConsoleError } from '@/server/utils/logger';

interface HeaderShellProps {
    children: React.ReactNode;
    mobileMenu?: React.ReactNode;
}

export function HeaderShell({ children, mobileMenu }: HeaderShellProps) {
    const pathname = usePathname();
    const router = useRouter();
    const searchParams = useSearchParams();
    const [isScrolled, setIsScrolled] = useState(false);
    const [mounted, setMounted] = useState(false);
    const headerRef = useRef<HTMLElement | null>(null);
 
    useEffect(() => {
        const needLogin = searchParams.get('needLogin');
        const callbackURL = searchParams.get('callbackURL') || '/lidmaatschap';
 
        if (needLogin === 'true') {
            router.replace(pathname || '/');
            authClient.signIn.social({ 
                provider: 'microsoft', 
                callbackURL
            }).catch(err => safeConsoleError('[HeaderShell.tsx][HeaderShell] [useEffect:Auto-login] Error during social sign-in', err));
        }
    }, [searchParams, pathname, router]);
 
    useEffect(() => {
        setMounted(true);
        const handleScroll = () => setIsScrolled(window.scrollY > 10);
        window.addEventListener('scroll', handleScroll, { passive: true });
        handleScroll();
        return () => window.removeEventListener('scroll', handleScroll);
    }, []);
    useEffect(() => {
        const el = headerRef.current;
        if (!el) return;

        const applyHeight = (h: number) => {
            requestAnimationFrame(() => {
                document.documentElement.style.setProperty('--header-height', `${Math.round(h)}px`);
            });
        };

        applyHeight(el.offsetHeight || 80);
        
        const ro = new ResizeObserver((entries) => {
            const entry = entries[0] as ResizeObserverEntry | undefined;
            if (entry) {
                const height = entry.borderBoxSize[0]?.blockSize ?? entry.contentRect.height;
                applyHeight(height);
            }
        });

        ro.observe(el);
        return () => ro.disconnect();
    }, []);
    if (pathname.startsWith('/intro/planning')) {
        return null;
    }

    return (
        <Box
            component="header"
            ref={headerRef}
            data-site-header
            data-scrolled={mounted && isScrolled ? 'true' : undefined}
            style={{
                top: 'var(--impersonation-banner-height, 0px)',
                minHeight: 'calc(80px + env(safe-area-inset-top, 0px))',
                paddingTop: 'env(safe-area-inset-top, 0px)'
            }}
        >
            <Flex mih={80} w="100%" flex={1} align="center">
                {children}
            </Flex>
            {mobileMenu}
        </Box>
    );
}
