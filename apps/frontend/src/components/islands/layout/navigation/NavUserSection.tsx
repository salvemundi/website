'use client';

import React from 'react';
import Link from '@/components/ui/Link';
import { User, Shield } from 'lucide-react';
import { Avatar, Button, Group, Text } from '@mantine/core';
import { authClient } from '@/lib/auth';
import { useAuth } from '@/features/auth/providers/auth-provider';
import { getImageUrl } from '@/lib/utils/image-utils';
import { ROUTES } from '@/lib/config/routes';
import { getLoginCallbackURL } from '@/lib/utils/login-redirect';
import { type EnrichedUser, type ExtendedSession } from '@/types/auth';

interface NavUserSectionProps {
    initialSession: ExtendedSession | null | undefined;
    user?: EnrichedUser | null;
    canAccessBeheer: boolean;
}

export function NavUserSection({ initialSession, user: propUser, canAccessBeheer }: NavUserSectionProps) {
    const { user: clientUser, isPending } = useAuth();

    const user = propUser !== undefined
        ? propUser
        : (isPending ? (initialSession?.user ?? null) : (clientUser ?? null));
    const isAuthenticated = !!user;

    const showBeheer = isAuthenticated && canAccessBeheer;

    return (
        <Group gap="xs" wrap="nowrap" justify="flex-end" style={{ flexShrink: 0 }}>
            {showBeheer && (
                <Button
                    component={Link}
                    href={ROUTES.BEHEER}
                    size="sm"
                    px={{ base: 'xs', md: 'sm' }}
                    aria-label="Beheer"
                >
                    <Group gap={8} wrap="nowrap">
                        <Shield size={16} />
                        <Text span visibleFrom="md" fz="sm" fw={600}>
                            Beheer
                        </Text>
                    </Group>
                </Button>
            )}

            {isAuthenticated ? (
                <Button
                    component={Link}
                    href={ROUTES.ACCOUNT}
                    size="sm"
                    px={{ base: 'xs', md: 'sm' }}
                    aria-label="Mijn profiel"
                >
                    <Group gap={8} wrap="nowrap">
                        <Avatar
                            src={user.avatar ? getImageUrl(user.avatar) : undefined}
                            alt={user.name || 'Profiel'}
                            size={22}
                            color="brand"
                        >
                            <User size={14} />
                        </Avatar>
                        <Text span visibleFrom="md" fz="sm" fw={600}>
                            Mijn profiel
                        </Text>
                    </Group>
                </Button>
            ) : (
                <Button
                    size="sm"
                    onClick={() => {
                        const params = new URLSearchParams(window.location.search);
                        void authClient.signIn.social({
                            provider: 'microsoft',
                            callbackURL: getLoginCallbackURL(params.get('callbackURL'), ROUTES.MEMBERSHIP)
                        });
                    }}
                    type="button"
                >
                    Inloggen
                </Button>
            )}
        </Group>
    );
}