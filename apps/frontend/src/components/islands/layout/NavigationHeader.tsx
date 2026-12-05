'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Box, Group, Text, Menu, UnstyledButton } from '@mantine/core';
import { ChevronDown } from 'lucide-react';
import { isPathActive } from '@/lib/utils/link-utils';
import Image from 'next/image';
import { ThemeToggle } from '@/components/islands/layout/ThemeToggle';
import { getPublicNavRoutes } from '@/lib/config/routes';
import { HeaderShell } from './navigation/HeaderShell';
import { NavUserSection } from './navigation/NavUserSection';
import { MobileNav } from './navigation/MobileNav';
import { useAuth } from '@/features/auth/providers/auth-provider';
import { type ExtendedSession } from '@/types/auth';
import { BRAND_CONFIG } from '@/lib/config/brand';

const NAV_ITEM_GAP_PX = 16;
const MORE_BUTTON_RESERVE_PX = 76;
const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

const SYNC_LAYOUT_SCRIPT = `
(function() {
  var nav = document.getElementById('main-desktop-nav');
  var more = document.getElementById('main-nav-more-btn');
  if (!nav || !more) return;
  var available = nav.clientWidth;
  if (available <= 0) return;
  var items = Array.prototype.slice.call(nav.querySelectorAll('[data-nav-slot]'));
  var widths = items.map(function(el) { return el.offsetWidth; });
  var total = widths.reduce(function(acc, w, i) { return acc + w + (i > 0 ? ${NAV_ITEM_GAP_PX} : 0); }, 0);
  if (total <= available) {
    more.style.display = 'none';
    return;
  }
  var used = 0;
  var overflowCount = 0;
  for (var i = 0; i < items.length; i++) {
    var next = used + (i > 0 ? ${NAV_ITEM_GAP_PX} : 0) + widths[i];
    if (next + ${NAV_ITEM_GAP_PX} + ${MORE_BUTTON_RESERVE_PX} <= available) {
      used = next;
    } else {
      items[i].style.display = 'none';
      overflowCount++;
    }
  }
  more.style.display = overflowCount > 0 ? 'inline-flex' : 'none';
})();
`;

interface NavigationHeaderProps {
    disabledRoutes?: string[];
    initialSession?: ExtendedSession | null;
    canAccessBeheer?: boolean;
    nonce?: string;
}

const NavigationHeader = ({
    disabledRoutes = [],
    initialSession,
    canAccessBeheer: initialCanAccessBeheer = false,
    nonce
}: NavigationHeaderProps) => {
    const pathname = usePathname() || '/';
    const { user: clientUser, isPending } = useAuth();
    const user = isPending ? (initialSession?.user ?? null) : (clientUser ?? null);
    const isAuthenticated = !!user;

    const canAccessBeheer = Boolean(
        user && (
            initialCanAccessBeheer ||
            user.permissions?.includes('ict') ||
            (user.committees && user.committees.length > 0)
        )
    );

    const navItems = useMemo(() => getPublicNavRoutes(disabledRoutes), [disabledRoutes]);
    const navRef = useRef<HTMLDivElement | null>(null);
    const moreBtnRef = useRef<HTMLButtonElement | null>(null);
    const [visibleCount, setVisibleCount] = useState<number>(navItems.length);

    const recalculate = useCallback(() => {
        const navEl = navRef.current;
        if (!navEl) return;

        const available = navEl.clientWidth;
        if (available <= 0) return;

        const slotElements = Array.from(navEl.querySelectorAll<HTMLElement>('[data-nav-slot]'));
        if (slotElements.length === 0) return;

        const widths = slotElements.map((el) => {
            const prevDisplay = el.style.display;
            el.style.display = '';
            const width = el.offsetWidth;
            el.style.display = prevDisplay;
            return width;
        });

        const total = widths.reduce((acc, w, i) => acc + w + (i > 0 ? NAV_ITEM_GAP_PX : 0), 0);
        if (total <= available) {
            setVisibleCount(navItems.length);
            if (moreBtnRef.current) moreBtnRef.current.style.display = 'none';
            return;
        }

        let used = 0;
        let fitCount = 0;

        for (const [i, width] of widths.entries()) {
            const next = used + (i > 0 ? NAV_ITEM_GAP_PX : 0) + width;
            if (next + NAV_ITEM_GAP_PX + MORE_BUTTON_RESERVE_PX <= available) {
                used = next;
                fitCount++;
            } else {
                break;
            }
        }

        setVisibleCount(fitCount);
        if (moreBtnRef.current) {
            moreBtnRef.current.style.display = fitCount < navItems.length ? 'inline-flex' : 'none';
        }
    }, [navItems.length]);

    useIsomorphicLayoutEffect(() => {
        recalculate();
        const navEl = navRef.current;
        if (!navEl) return;

        const ro = new ResizeObserver(recalculate);
        ro.observe(navEl);

        let cancelled = false;
        if (typeof document !== 'undefined' && 'fonts' in document) {
            void document.fonts.ready.then(() => {
                if (!cancelled) recalculate();
            });
        }

        return () => {
            cancelled = true;
            ro.disconnect();
        };
    }, [recalculate]);

    const overflowNavItems = navItems.slice(visibleCount);
    const isOverflowActive = overflowNavItems.some((item) => isPathActive(pathname, item.href));

    return (
        <HeaderShell>
            <Group
                h={80}
                w="100%"
                justify="space-between"
                align="center"
                gap="md"
                px={{ base: 'md', lg: 'xl' }}
                wrap="nowrap"
                pos="relative"
                style={{ zIndex: 10 }}
            >
                <Box style={{ flexShrink: 0 }}>
                    <Link href="/" data-header-logo>
                        <Box pos="relative" w={48} h={48}>
                            <Image
                                src={BRAND_CONFIG.logoLightMode}
                                alt="Salve Mundi Logo"
                                fill
                                className="object-contain dark:hidden"
                                priority
                            />
                            <Image
                                src={BRAND_CONFIG.logoDarkMode}
                                alt="Salve Mundi Logo"
                                fill
                                className="hidden object-contain dark:block"
                                priority
                            />
                        </Box>
                        <Box visibleFrom="md" style={{ whiteSpace: 'nowrap' }}>
                            <Text fz="xs" lh={1} fw={600} c="brand">
                                Salve Mundi
                            </Text>
                            <Text fz="xs" fw={600} mt={2}>
                                Fontys ICT
                            </Text>
                        </Box>
                    </Link>
                </Box>

                <Box
                    id="main-desktop-nav"
                    component="nav"
                    ref={navRef}
                    visibleFrom="md"
                    pos="relative"
                    py={10}
                    style={{
                        flex: 1,
                        minWidth: 0,
                        overflowX: 'clip',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                    }}
                    aria-label="Hoofdnavigatie"
                >
                    <Group gap={NAV_ITEM_GAP_PX} justify="center" wrap="nowrap">
                        {navItems.map((link, index) => {
                            const active = isPathActive(pathname, link.href);
                            const isHidden = index >= visibleCount;
                            return (
                                <Box
                                    key={link.href}
                                    data-nav-slot
                                    suppressHydrationWarning
                                    style={{
                                        flexShrink: 0,
                                        display: isHidden ? 'none' : undefined,
                                    }}
                                >
                                    <Link
                                        href={link.href}
                                        prefetch={false}
                                        aria-current={active ? 'page' : undefined}
                                        data-header-nav-link
                                    >
                                        <Text span inherit fz="clamp(13px, 1vw, 15px)" fw={600}>
                                            {link.name}
                                        </Text>
                                        <Box
                                            mod={{ 'nav-underline': true }}
                                            pos="absolute"
                                            bottom={-8}
                                            left={0}
                                            h={2}
                                            w="100%"
                                            bg="var(--mantine-color-brand-filled)"
                                            style={{
                                                transformOrigin: 'left',
                                                borderRadius: '9999px',
                                                transition: 'transform 200ms ease-out',
                                            }}
                                        />
                                    </Link>
                                </Box>
                            );
                        })}

                        <Menu
                            trigger="click-hover"
                            openDelay={40}
                            closeDelay={350}
                            position="bottom-start"
                            offset={10}
                            radius="md"
                            shadow="sm"
                        >
                            <Menu.Target>
                                <UnstyledButton
                                    id="main-nav-more-btn"
                                    ref={moreBtnRef}
                                    suppressHydrationWarning
                                    aria-current={isOverflowActive ? 'page' : undefined}
                                    data-header-nav-link
                                    style={{
                                        display: overflowNavItems.length > 0 ? 'inline-flex' : 'none',
                                        alignItems: 'center',
                                        gap: 4,
                                        flexShrink: 0,
                                        outline: 'none',
                                    }}
                                >
                                    <Text span inherit fz="clamp(13px, 1vw, 15px)" fw={600}>
                                        Meer
                                    </Text>
                                    <ChevronDown size={14} />
                                    <Box
                                        mod={{ 'nav-underline': true }}
                                        pos="absolute"
                                        bottom={-8}
                                        left={0}
                                        h={2}
                                        w="100%"
                                        bg="var(--mantine-color-brand-filled)"
                                        style={{
                                            transformOrigin: 'left',
                                            borderRadius: '9999px',
                                            transition: 'transform 200ms ease-out',
                                        }}
                                    />
                                </UnstyledButton>
                            </Menu.Target>

                            {overflowNavItems.length > 0 && (
                                <Menu.Dropdown
                                    p={4}
                                    miw={180}
                                    style={{
                                        backgroundColor: 'color-mix(in srgb, var(--mantine-color-body) 82%, transparent)',
                                        backdropFilter: 'blur(16px)',
                                        WebkitBackdropFilter: 'blur(16px)',
                                        border: '1px solid color-mix(in srgb, var(--mantine-color-text) 10%, transparent)',
                                    }}
                                >
                                    {overflowNavItems.map((link) => {
                                        const active = isPathActive(pathname, link.href);
                                        return (
                                            <Menu.Item
                                                key={link.href}
                                                component={Link}
                                                href={link.href}
                                                prefetch={false}
                                                py={8}
                                                px={12}
                                                fz="sm"
                                                fw={active ? 600 : 500}
                                                c={active ? 'brand' : undefined}
                                                style={{
                                                    borderRadius: 'var(--mantine-radius-sm)',
                                                }}
                                            >
                                                {link.name}
                                            </Menu.Item>
                                        );
                                    })}
                                </Menu.Dropdown>
                            )}
                        </Menu>
                    </Group>
                </Box>

                <Group gap="xs" wrap="nowrap" justify="flex-end" style={{ flexShrink: 0 }}>
                    <NavUserSection
                        initialSession={initialSession}
                        user={user}
                        canAccessBeheer={canAccessBeheer}
                    />

                    <ThemeToggle />

                    <Box hiddenFrom="md">
                        <MobileNav
                            user={user}
                            isAuthenticated={isAuthenticated}
                            navItems={navItems}
                            canAccessBeheer={canAccessBeheer}
                        />
                    </Box>
                </Group>
            </Group>
            <script nonce={nonce}>{SYNC_LAYOUT_SCRIPT}</script>
        </HeaderShell>
    );
};

export default NavigationHeader;