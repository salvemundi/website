'use client';

import { ShieldAlert, Home } from 'lucide-react';
import Link from '@/components/ui/Link';
import BackButton from '@/components/ui/BackButton';
import { Button, Center, Container, Group, Stack, Text, ThemeIcon, Title } from '@mantine/core';

interface BeheerUnauthorizedProps {
    title?: string;
    description?: string;
    backHref?: string;
}

export default function BeheerUnauthorized({
    title = 'Geen toegang',
    description = 'Je hebt geen rechten om deze sectie te bekijken. Neem contact op met de ICT-commissie als je denkt dat dit een fout is.',
    backHref,
}: BeheerUnauthorizedProps) {
    return (
        <Container size="sm" py="xl">
            <Center mih="70vh">
                <Stack align="center" ta="center" gap="lg">
                    <ThemeIcon size="xl">
                        <ShieldAlert size={36} />
                    </ThemeIcon>

                    <Text size="sm" fw={900} c="brand" tt="uppercase" lts={2}>
                        403
                    </Text>

                    <Title order={2} fz={{ base: '2rem', sm: '2.5rem' }}>
                        {title}
                    </Title>

                    <Text c="dimmed" maw={440}>
                        {description}
                    </Text>

                    <Group justify="center" gap="md">
                        <Button
                            component={Link}
                            href="/"
                            size="md"
                            leftSection={<Home size={16} />}
                        >
                            Terug naar Home
                        </Button>

                        <BackButton href={backHref} size="md" label="Vorige Pagina" />
                    </Group>
                </Stack>
            </Center>
        </Container>
    );
}
