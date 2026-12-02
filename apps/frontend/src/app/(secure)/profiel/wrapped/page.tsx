import Link from '@/components/ui/Link';
import BackButton from '@/components/ui/BackButton';
import { Button, Container, Stack, Text, Title } from '@mantine/core';
import { getMySamuWrapped } from '@/server/actions/profile/samu-wrapped.actions';
import SamuWrappedIsland from '@/components/islands/account/wrapped/SamuWrappedIsland';

export const metadata = {
    title: 'Samu Wrapped | SV Salve Mundi',
    description: 'Jouw jaar bij Salve Mundi in cijfers.'
};

export const dynamic = 'force-dynamic';

interface PageProps {
    searchParams: Promise<{ jaar?: string }>;
}

export default async function SamuWrappedPage({ searchParams }: PageProps) {
    const { jaar } = await searchParams;
    const result = await getMySamuWrapped(jaar ? Number(jaar) : undefined);

    if (result.status === 'membership_expired') {
        return (
            <Container size="xs" py={80}>
                <Stack align="center" gap="md" ta="center">
                    <Text fz="h1" lh={1}>🔒</Text>
                    <Title order={1} fz="h2">Verleng je account</Title>
                    <Text c="dimmed">
                        Je lidmaatschap is verlopen. Verleng je account voordat je jouw Samu Wrapped kunt bekijken.
                    </Text>
                    <Button component={Link} href="/lidmaatschap" mt="sm">Lidmaatschap verlengen</Button>
                    <BackButton href="/profiel" label="Terug naar profiel" />
                </Stack>
            </Container>
        );
    }

    if (result.status !== 'ok') {
        return (
            <Container size="xs" py={80}>
                <Stack align="center" gap="md" ta="center">
                    <Text fz="h1" lh={1}>🎁</Text>
                    <Title order={1} fz="h2">Samu Wrapped komt eraan</Title>
                    <Text c="dimmed">
                        Aan het einde van het jaar zie je hier jouw persoonlijke jaaroverzicht. Nog even geduld!
                    </Text>
                    <BackButton href="/profiel" label="Terug naar profiel" mt="sm" />
                </Stack>
            </Container>
        );
    }

    return <SamuWrappedIsland stats={result.stats} />;
}
