'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Box, Flex, Group, Text, Menu, UnstyledButton } from '@mantine/core';
import { ChevronDown } from 'lucide-react';
import { isPathActive } from '@/lib/utils/link-utils';
import Image from 'next/image';
import { ThemeToggle } from '@/components/islands/layout/ThemeToggle';
import { SeasonalEffectsToggle } from '@/components/islands/layout/SeasonalEffectsToggle';
import { getPublicNavRoutes } from '@/lib/config/routes';
import { HeaderShell } from './navigation/HeaderShell';
import { NavUserSection } from './navigation/NavUserSection';
import { MobileNav } from './navigation/MobileNav';
import { useAuth } from '@/features/auth/providers/auth-provider';
import { type ExtendedSession } from '@/types/auth';
import { BRAND_CONFIG } from '@/lib/config/brand';

type MantineDesktopTier = 'lg' | 'xl';
type DesktopTier = MantineDesktopTier | 'xxl';

interface DesktopNavLimits {
    readonly md: number;
    readonly lg: number;
    readonly xl: number;
    readonly xxl: number;
}

const DESKTOP_NAV_LIMITS: Record<'compact' | 'wide', DesktopNavLimits> = {
    compact: { md: 7, lg: 10, xl: 12, xxl: 13 },
    wide: { md: 5, lg: 8, xl: 10, xxl: 12 },
};

function getBarVisibleFrom(index: number, limits: DesktopNavLimits): DesktopTier | undefined {
    if (index < limits.md) return undefined;
    if (index < limits.lg) return 'lg';
    if (index < limits.xl) return 'xl';
    return 'xxl';
}

function getOverflowHiddenFrom(index: number, limits: DesktopNavLimits): DesktopTier | undefined {
    if (index < limits.lg) return 'lg';
    if (index < limits.xl) return 'xl';
    if (index < limits.xxl) return 'xxl';
    return undefined;
}

function getMoreButtonHiddenFrom(itemCount: number, limits: DesktopNavLimits): DesktopTier | undefined {
    if (itemCount <= limits.lg) return 'lg';
    if (itemCount <= limits.xl) return 'xl';
    if (itemCount <= limits.xxl) return 'xxl';
    return undefined;
}

function getVisibleFromProps(tier: DesktopTier | undefined): {
    visibleFrom?: MantineDesktopTier;
    mod?: { 'nav-visible-from': 'xxl' };
} {
    if (tier === 'xxl') return { mod: { 'nav-visible-from': 'xxl' } };
    return { visibleFrom: tier };
}

function getHiddenFromProps(tier: DesktopTier | undefined): {
    hiddenFrom?: MantineDesktopTier;
    mod?: { 'nav-hidden-from': 'xxl' };
} {
    if (tier === 'xxl') return { mod: { 'nav-hidden-from': 'xxl' } };
    return { hiddenFrom: tier };
}

function NavUnderline({ active, hiddenFrom }: { active?: boolean; hiddenFrom?: DesktopTier }) {
    const hiddenProps = getHiddenFromProps(hiddenFrom);
    const mod = active
        ? hiddenProps.mod
        : { 'nav-underline': true, ...hiddenProps.mod };

    return (
        <Box
            mod={mod}
            hiddenFrom={hiddenProps.hiddenFrom}
            pos="absolute"
            bottom={-8}
            left={0}
            h={2}
            w="100%"
            bg="var(--mantine-color-brand-filled)"
            style={{
                transformOrigin: 'left',
                borderRadius: '9999px',
                transition: active ? undefined : 'transform 200ms ease-out',
            }}
        />
    );
}

interface NavigationHeaderProps {
    disabledRoutes?: string[];
    initialSession?: ExtendedSession | null;
    canAccessBeheer?: boolean;
}

const NavigationHeader = ({
    disabledRoutes = [],
    initialSession,
    canAccessBeheer: initialCanAccessBeheer = false,
}: NavigationHeaderProps) => {
    const pathname = usePathname() || '/';
    const { user: clientUser, isPending, error } = useAuth();
    const user = isPending || error ? (initialSession?.user ?? null) : (clientUser ?? null);
    const isAuthenticated = !!user;
    const canAccessBeheer = Boolean(user && initialCanAccessBeheer);

    const limits = canAccessBeheer ? DESKTOP_NAV_LIMITS.wide : DESKTOP_NAV_LIMITS.compact;
    const navItems = useMemo(() => getPublicNavRoutes(disabledRoutes), [disabledRoutes]);
    const barItems = navItems.slice(0, limits.xxl);
    const overflowItems = navItems.slice(limits.md);
    const moreHiddenProps = getHiddenFromProps(getMoreButtonHiddenFrom(navItems.length, limits));

    const activeIndex = navItems.findIndex((item) => isPathActive(pathname, item.href));
    const isAlwaysOverflowActive = activeIndex >= limits.xxl;
    const activeOverflowHiddenFrom =
        activeIndex >= limits.md && activeIndex < limits.xxl
            ? getOverflowHiddenFrom(activeIndex, limits)
            : undefined;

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
                                sizes="48px"
                                className="object-contain dark:hidden"
                                priority
                            />
                            <Image
                                src={BRAND_CONFIG.logoDarkMode}
                                alt="Salve Mundi Logo"
                                fill
                                sizes="48px"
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

                <Flex
                    id="main-desktop-nav"
                    component="nav"
                    visibleFrom="md"
                    pos="relative"
                    py={10}
                    flex={1}
                    miw={0}
                    align="center"
                    justify="center"
                    aria-label="Hoofdnavigatie"
                >
                    <Flex gap={{ md: 12, lg: 14, xl: 16 }} align="center" justify="center" wrap="nowrap">
                        {barItems.map((link, index) => {
                            const active = isPathActive(pathname, link.href);
                            const visibleProps = getVisibleFromProps(getBarVisibleFrom(index, limits));
                            return (
                                <Box
                                    key={link.href}
                                    {...visibleProps}
                                    style={{ flexShrink: 0 }}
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
                                        <NavUnderline />
                                    </Link>
                                </Box>
                            );
                        })}

                        {overflowItems.length > 0 && (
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
                                        {...moreHiddenProps}
                                        aria-current={isAlwaysOverflowActive ? 'page' : undefined}
                                        data-header-nav-link
                                        style={{
                                            gap: 4,
                                            outline: 'none',
                                        }}
                                    >
                                        <Text span inherit fz="clamp(13px, 1vw, 15px)" fw={600}>
                                            Meer
                                        </Text>
                                        <ChevronDown size={14} />
                                        <NavUnderline />
                                        {activeOverflowHiddenFrom && (
                                            <NavUnderline active hiddenFrom={activeOverflowHiddenFrom} />
                                        )}
                                    </UnstyledButton>
                                </Menu.Target>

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
                                    {overflowItems.map((link, overflowIndex) => {
                                        const active = isPathActive(pathname, link.href);
                                        const hiddenProps = getHiddenFromProps(
                                            getOverflowHiddenFrom(overflowIndex + limits.md, limits)
                                        );
                                        return (
                                            <Menu.Item
                                                key={link.href}
                                                component={Link}
                                                href={link.href}
                                                prefetch={false}
                                                {...hiddenProps}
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
                            </Menu>
                        )}
                    </Flex>
                </Flex>

                <Group gap="xs" wrap="nowrap" justify="flex-end" style={{ flexShrink: 0 }}>
                    <NavUserSection
                        user={user}
                        canAccessBeheer={canAccessBeheer}
                    />

                    <SeasonalEffectsToggle />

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
        </HeaderShell>
    );
};

export default NavigationHeader;
