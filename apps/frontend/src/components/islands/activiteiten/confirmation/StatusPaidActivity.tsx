'use client';

import { Box, Card, SimpleGrid, Stack, Text, Title } from '@mantine/core';
import QRDisplay from '@/shared/ui/QRDisplay';
import TicketQrDownloadButton from '@/shared/ui/TicketQrDownloadButton';

export interface ActivitySignupData {
    amount_tickets?: number;
    tickets?: Array<{ qr_token: string | null }>;
    qr_token?: string | null;
    id?: string | number | null;
    event_id?: { id?: string | number; name: string; custom_url?: string };
    event?: { custom_url?: string | null } | null;
    custom_url?: string;
}

interface StatusPaidActivityProps {
    signupData: ActivitySignupData | null;
}

export default function StatusPaidActivity({ signupData }: StatusPaidActivityProps) {
    const amount = signupData?.amount_tickets || signupData?.tickets?.length || 1;
    const eventName = signupData?.event_id?.name || 'Activiteit';

    return (
        <SimpleGrid
            cols={{ base: 1, sm: Math.min(amount, 2), lg: Math.min(amount, 3) }}
            spacing="lg"
            w="100%"
        >
            {Array.from({ length: amount }).map((_, i) => {
                const tickets = signupData?.tickets || [];
                const ticket = tickets.find((_, idx) => idx === i);
                const ticketQrToken =
                    ticket?.qr_token || `${signupData?.qr_token || ''}${amount > 1 ? `#${i}` : ''}`;

                return (
                    <Card
                        key={i}
                        id={`ticket-card-${i}`}
                        pos="relative"
                        padding="xl"
                        withBorder
                        shadow="sm"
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
                            <Box
                                p="md"
                                bg="var(--mantine-color-white)"
                                style={{
                                    borderRadius: 'var(--mantine-radius-lg)',
                                    boxShadow: 'var(--mantine-shadow-md)',
                                }}
                            >
                                <QRDisplay qrToken={ticketQrToken} size={180} />
                            </Box>
                            <Stack gap={2}>
                                <Title order={3} size="h4">
                                    {eventName}
                                </Title>
                                <Text size="sm" fw={700} c="dimmed">
                                    #{signupData?.id}
                                    {amount > 1 ? `-${i + 1}` : ''}
                                </Text>
                            </Stack>
                        </Stack>
                    </Card>
                );
            })}
        </SimpleGrid>
    );
}
