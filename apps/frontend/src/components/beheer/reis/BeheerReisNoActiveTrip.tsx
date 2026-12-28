import { Plane, Plus } from 'lucide-react';
import { Button, Card, Center, Container, Stack, Text, ThemeIcon, Title } from '@mantine/core';
import Link from '@/components/ui/Link';
import { PageHeader } from '@/shared/ui/PageHeader';
import BeheerReisSwitcher from '@/components/ui/beheer/BeheerReisSwitcher';
import type { BeheerTripSummary } from '@/lib/reis/trip-beheer.utils';

interface BeheerReisNoActiveTripProps {
    title: string;
    backHref: string;
    trips: readonly BeheerTripSummary[];
    targetPath?: string;
}

export default function BeheerReisNoActiveTrip({
    title,
    backHref,
    trips,
    targetPath,
}: BeheerReisNoActiveTripProps) {
    const hasArchivedTrips = trips.length > 0;

    return (
        <Container size="xl" py="lg">
            <Stack gap="lg">
                <PageHeader
                    title={title}
                    backHref={backHref}
                    actions={
                        <BeheerReisSwitcher
                            trips={trips}
                            activeTripId={null}
                            targetPath={targetPath}
                        />
                    }
                />

                <Center py="xl">
                    <Card withBorder padding="xl" maw={560} w="100%" ta="center">
                        <Stack align="center" gap="md" py="lg">
                            <ThemeIcon size="xl">
                                <Plane size={32} />
                            </ThemeIcon>
                            <Title order={2} size="h3" c="brand">
                                Geen actieve reis
                            </Title>
                            <Text size="sm" c="dimmed">
                                {hasArchivedTrips
                                    ? 'Alle bestaande reizen zijn afgelopen. Maak een nieuwe reis aan of bekijk een vorige reis via het archief.'
                                    : 'Er zijn momenteel geen reizen in het systeem. Maak een nieuwe reis aan om te beginnen.'}
                            </Text>
                            <Button
                                component={Link}
                                href="/beheer/reis/nieuw"
                                leftSection={<Plus size={16} />}
                            >
                                Nieuwe reis aanmaken
                            </Button>
                        </Stack>
                    </Card>
                </Center>
            </Stack>
        </Container>
    );
}
