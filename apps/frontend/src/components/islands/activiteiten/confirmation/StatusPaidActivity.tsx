'use client';

import Link from 'next/link';
import { CheckCircle2, QrCode } from 'lucide-react';
import { Box, Button, Card, Container, Group, SimpleGrid, Stack, Text, ThemeIcon, Title } from '@mantine/core';
import BackButton from '@/components/ui/BackButton';
import QRDisplay from '@/shared/ui/QRDisplay';
import TicketQrDownloadButton from '@/shared/ui/TicketQrDownloadButton';
import { type SignupData } from '../ConfirmationIsland';

interface StatusPaidActivityProps {
    signupData: SignupData | null;
    isLoggedIn: boolean;
}

export default function StatusPaidActivity({
    signupData,
    isLoggedIn
}: StatusPaidActivityProps) {
    const amount = signupData?.amount_tickets || (signupData?.tickets?.length) || 1;
    const eventName = signupData?.event_id?.name || 'Activiteit';
    const redirectUrl = signupData?.event?.custom_url || signupData?.event_id?.custom_url || signupData?.custom_url;

    return (
        <Stack gap="xl">
            <Stack align="center" gap="md" ta="center">
                <ThemeIcon size="xl" color="success">
                    <CheckCircle2 size={48} />
                </ThemeIcon>
                <Title order={1} fz={{ base: '2.25rem', md: '3.75rem' }} lh={1}>
                    Aanmelding <Text span c="success" inherit>geslaagd!</Text>
                </Title>
                <Text size="lg" c="dimmed" maw={460}>
                    Bedankt! Je ticket{amount > 1 ? 's' : ''} {amount > 1 ? 'zijn' : 'is'} nu beschikbaar.
                </Text>
                {redirectUrl && (
                    <Text size="md" fw={600} c="brand">
                        Je wordt zo automatisch doorgestuurd...
                    </Text>
                )}
            </Stack>

            <Container size="lg" w="100%" p={0}>
                <SimpleGrid cols={{ base: 1, sm: Math.min(amount, 2), lg: Math.min(amount, 3) }} spacing="lg">
                    {Array.from({ length: amount }).map((_, i) => {
                        const tickets = signupData?.tickets || [];
                        const ticket = tickets.find((_, idx) => idx === i);
                        const ticketQrToken = ticket?.qr_token || `${signupData?.qr_token || ''}${amount > 1 ? `#${i}` : ''}`;

                        return (
                            <Card
                                key={i}
                                id={`ticket-card-${i}`}
                                pos="relative"
                                padding="xl"
                                withBorder
                                shadow="lg"
                            >
                                <Box pos="absolute" top={16} right={16}>
                                    <TicketQrDownloadButton
                                        qrToken={ticketQrToken}
                                        title={eventName}
                                        subtitle={amount > 1 ? `Ticket ${i + 1} / ${amount}` : undefined}
                                        label="Download Ticket"
                                        iconOnly
                                    />
                                </Box>

                                <Stack align="center" gap="md" ta="center">
                                    <Text size="md" fw={600} c="brand">
                                        Ticket {i + 1} / {amount}
                                    </Text>
                                    <Box p="md" bg="var(--mantine-color-white)" style={{ borderRadius: 'var(--mantine-radius-lg)', boxShadow: 'var(--mantine-shadow-md)' }}>
                                        <QRDisplay
                                            qrToken={ticketQrToken}
                                            size={180}
                                        />
                                    </Box>
                                    <Stack gap={2}>
                                        <Title order={3} size="h4">
                                            {eventName}
                                        </Title>
                                        <Text size="sm" fw={700} c="dimmed">
                                            #{signupData?.id}{amount > 1 ? `-${i + 1}` : ''}
                                        </Text>
                                    </Stack>
                                </Stack>
                            </Card>
                        );
                    })}
                </SimpleGrid>
            </Container>

            <Group justify="center" gap="md" wrap="wrap" pt="sm">
                <BackButton href="/activiteiten" size="lg" label="Terug naar overzicht" />
                {isLoggedIn && (
                    <Button
                        component={Link}
                        href="/profiel/tickets"
                        size="lg"
                        leftSection={<QrCode size={18} />}
                    >
                        Alle tickets
                    </Button>
                )}
            </Group>
        </Stack>
    );
}
