import { z } from 'zod';
import Link from '@/components/ui/Link';
import BackButton from '@/components/ui/BackButton';
import { Button, Container, Stack, Text, ThemeIcon, Title } from '@mantine/core';
import { AlertTriangle, Gift, Heart, Lock } from 'lucide-react';
import { FocusModeScope } from '@/components/providers/FocusModeProvider';
import { ROUTES } from '@/lib/config/routes';
import { getMySamuWrapped } from '@/server/actions/profile/samu-wrapped.actions';
import SamuWrappedIsland from '@/components/islands/account/wrapped/SamuWrappedIsland';

export const metadata = {
    title: 'Samu Wrapped | SV Salve Mundi',
    description: 'Jouw jaar bij Salve Mundi in cijfers.'
};

export const dynamic = 'force-dynamic';

const wrappedSearchParamsSchema = z.object({
    jaar: z.coerce.number().int().min(2020).max(2100).optional()
});

interface PageProps {
    searchParams: Promise<{ jaar?: string }>;
}

export default async function SamuWrappedPage({ searchParams }: PageProps) {
    const rawParams = await searchParams;
    const parsedParams = wrappedSearchParamsSchema.safeParse({
        jaar: rawParams.jaar === '' ? undefined : rawParams.jaar
    });
    const result = await getMySamuWrapped(parsedParams.success ? parsedParams.data.jaar : undefined);

    if (result.status === 'membership_expired') {
        return (
            <Container size="xs" py={80}>
                <Stack align="center" gap="md" ta="center">
                    <ThemeIcon size={56} variant="light" color="brand">
                        <Lock size={28} aria-hidden="true" />
                    </ThemeIcon>
                    <Title order={1} fz="h2">Verleng eerst je lidmaatschap</Title>
                    <Text c="dimmed">
                        {result.wasMemberInYear
                            ? `Jouw Samu Wrapped ${result.year} staat klaar! Je lidmaatschap is inmiddels verlopen. Verleng je account eerst om jouw jaaroverzicht te bekijken.`
                            : 'Je lidmaatschap is verlopen. Verleng je account eerst om jouw Samu Wrapped te bekijken.'}
                    </Text>
                    <Button component={Link} href={ROUTES.MEMBERSHIP} mt="sm">Lidmaatschap verlengen</Button>
                    <BackButton href={ROUTES.ACCOUNT} label="Terug naar profiel" />
                </Stack>
            </Container>
        );
    }

    if (result.status === 'not_member') {
        return (
            <Container size="xs" py={80}>
                <Stack align="center" gap="md" ta="center">
                    <ThemeIcon size={56} variant="light" color="brand">
                        <Heart size={28} aria-hidden="true" />
                    </ThemeIcon>
                    <Title order={1} fz="h2">Alleen voor leden</Title>
                    <Text c="dimmed">
                        Samu Wrapped is exclusief voor leden van Salve Mundi. Word lid en bekijk volgend jaar jouw jaaroverzicht!
                    </Text>
                    <Button component={Link} href={ROUTES.MEMBERSHIP} mt="sm">Lid worden</Button>
                    <BackButton href={ROUTES.ACCOUNT} label="Terug naar profiel" />
                </Stack>
            </Container>
        );
    }

    if (result.status === 'error') {
        return (
            <Container size="xs" py={80}>
                <Stack align="center" gap="md" ta="center">
                    <ThemeIcon size={56} variant="light" color="accent">
                        <AlertTriangle size={28} aria-hidden="true" />
                    </ThemeIcon>
                    <Title order={1} fz="h2">Er ging iets mis</Title>
                    <Text c="dimmed">
                        We konden jouw Samu Wrapped nu even niet laden. Probeer het over een momentje nog eens.
                    </Text>
                    <Button component={Link} href={ROUTES.WRAPPED} mt="sm">Opnieuw proberen</Button>
                    <BackButton href={ROUTES.ACCOUNT} label="Terug naar profiel" />
                </Stack>
            </Container>
        );
    }

    if (result.status !== 'ok') {
        return (
            <Container size="xs" py={80}>
                <Stack align="center" gap="md" ta="center">
                    <ThemeIcon size={56} variant="light" color="brand">
                        <Gift size={28} aria-hidden="true" />
                    </ThemeIcon>
                    <Title order={1} fz="h2">Samu Wrapped komt eraan</Title>
                    <Text c="dimmed">
                        Aan het einde van het jaar zie je hier jouw persoonlijke jaaroverzicht. Nog even geduld!
                    </Text>
                    <BackButton href={ROUTES.ACCOUNT} label="Terug naar profiel" mt="sm" />
                </Stack>
            </Container>
        );
    }

    return (
        <FocusModeScope>
            <SamuWrappedIsland stats={result.stats} />
        </FocusModeScope>
    );
}
