'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { AlertTriangle, RefreshCcw, Home } from 'lucide-react';
import { Button, Center, Container, Group, Stack, Text, ThemeIcon, Title } from '@mantine/core';
import {
    attemptChunkErrorRecovery,
    isChunkLoadError,
    reportClientError,
} from '@/lib/utils/client-error-reporting';

interface GlobalErrorProps {
    error: Error & { digest?: string };
    reset: () => void;
    title?: string;
    description?: string;
}

export default function GlobalError({
    error,
    reset,
    title = 'Er is iets misgegaan',
    description,
}: GlobalErrorProps) {
    const chunkError = isChunkLoadError(error);

    useEffect(() => {
        const autoReloaded = isChunkLoadError(error) ? attemptChunkErrorRecovery() : false;
        reportClientError({
            source: 'error-boundary',
            error,
            digest: error.digest ?? null,
            autoReloaded,
        });
    }, [error]);

    const resolvedDescription = chunkError
        ? 'Een onderdeel van deze pagina kon niet worden geladen (bijvoorbeeld door een korte netwerkpiek of een nieuwe versie van de website). Vernieuw de pagina om door te gaan.'
        : description ||
          error.message ||
          'Onze servers konden het verzoek niet verwerken. Probeer het opnieuw of ga terug naar de homepagina.';

    const handleRetry = (): void => {
        if (chunkError && typeof window !== 'undefined') {
            window.location.reload();
            return;
        }
        reset();
    };

    return (
        <Container size="sm">
            <Center mih="60vh">
                <Stack align="center" gap="lg" ta="center">
                    <ThemeIcon size="xl" color="error">
                        <AlertTriangle size={40} />
                    </ThemeIcon>

                    <Title order={2} fz={{ base: '1.75rem', sm: '2.25rem' }}>
                        {title}
                    </Title>

                    <Text c="dimmed" maw={460}>
                        {resolvedDescription}
                    </Text>

                    <Group justify="center" gap="md">
                        <Button
                            type="button"
                            size="md"
                            onClick={handleRetry}
                            leftSection={<RefreshCcw size={16} />}
                        >
                            {chunkError ? 'Pagina Vernieuwen' : 'Opnieuw Proberen'}
                        </Button>

                        <Button
                            component={Link}
                            href="/"
                            size="md"
                            variant="default"
                            leftSection={<Home size={16} />}
                        >
                            Terug naar Home
                        </Button>
                    </Group>

                    {error.digest && (
                        <Text size="xs" ff="monospace" c="dimmed" tt="uppercase" opacity={0.6}>
                            Err-ID: {error.digest}
                        </Text>
                    )}
                </Stack>
            </Center>
        </Container>
    );
}
