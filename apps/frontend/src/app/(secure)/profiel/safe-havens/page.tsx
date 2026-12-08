import type { Metadata } from 'next';
import { Card, Container, Stack, Text, Title } from '@mantine/core';
import { PageHeader } from '@/shared/ui/PageHeader';

export const metadata: Metadata = {
    title: 'Safe Haven | SV Salve Mundi',
    description: 'Safe Haven Beschikbaarheid'
};

export default function SafeHavenPage() {
    return (
        <Container size="xl" py="lg">
            <Stack gap="lg">
                <PageHeader title="Safe Haven Beschikbaarheid" backHref="/profiel" backLabel="Terug naar profiel" />

                <Card padding="xl">
                    <Stack align="center" ta="center" gap="md">
                        <Title order={2} size="h3">
                            Bewerken van beschikbaarheid uitgeschakeld
                        </Title>
                        <Text c="dimmed" maw={640}>
                            Het bijwerken van Safe Haven beschikbaarheid is momenteel uitgeschakeld. Neem contact op met het bestuur
                            als je deze functionaliteit nodig hebt.
                        </Text>
                    </Stack>
                </Card>
            </Stack>
        </Container>
    );
}
