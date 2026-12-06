'use client';

import React, { useState } from 'react';
import { type PubCrawlTicket } from '@salvemundi/validations/schema/pub-crawl.zod';
import QRDisplay from '@/shared/ui/QRDisplay';
import TicketQrDownloadButton from '@/shared/ui/TicketQrDownloadButton';
import { CheckCircle2 } from 'lucide-react';
import { Badge, Box, Card, Divider, Group, Paper, SimpleGrid, Stack, Text, Title } from '@mantine/core';

interface KroegentochtTicketsIslandProps {
    initialTickets?: PubCrawlTicket[];
    userEmail?: string;
}

export default function KroegentochtTicketsIsland({ initialTickets = [], userEmail }: KroegentochtTicketsIslandProps) {
    const [tickets] = useState<PubCrawlTicket[]>(initialTickets);

    if (tickets.length === 0) return null;

    return (
        <Card padding="xl" shadow="xl" withBorder mb="xl">
            <Stack gap="lg">
                <Stack gap={4}>
                    <Group gap="xs">
                        <Text span c="success" lh={1}>
                            <CheckCircle2 size={24} />
                        </Text>
                        <Title order={2} size="h3" c="brand">
                            Jouw Tickets
                        </Title>
                    </Group>
                    <Text size="sm" c="dimmed">
                        {`Hieronder vind je de tickets voor ${userEmail || 'jouw account'}.`}
                    </Text>
                </Stack>

                <SimpleGrid cols={{ base: 1, md: 2, lg: 3 }} spacing="lg">
                    {tickets.map((ticket, i) => (
                        <Paper key={ticket.id} p="lg" withBorder>
                            <Stack align="center" gap="md">
                                <Box p="xs" bg="var(--mantine-color-white)" style={{ borderRadius: 'var(--mantine-radius-md)' }}>
                                    <QRDisplay qrToken={ticket.qr_token} size={180} />
                                </Box>

                                <Stack w="100%" gap="xs" mt="xs">
                                    <Group justify="space-between" align="flex-end">
                                        <Text size="xs" fw={700} tt="uppercase" c="dimmed">
                                            Deelnemer
                                        </Text>
                                        <Text size="sm" fw={900}>
                                            {ticket.name} {ticket.initial}.
                                        </Text>
                                    </Group>
                                    <Divider />
                                    <Group justify="space-between" align="center">
                                        <Text size="xs" fw={700} tt="uppercase" c="dimmed">
                                            Status
                                        </Text>
                                        <Badge
                                            size="sm"
                                            color={ticket.checked_in ? 'success' : 'brand'}
                                        >
                                            {ticket.checked_in ? 'Ingecheckt' : 'Geldig'}
                                        </Badge>
                                    </Group>
                                </Stack>

                                <TicketQrDownloadButton
                                    qrToken={ticket.qr_token}
                                    title={`Kroegentocht Ticket ${i + 1}`}
                                    subtitle={`${ticket.name} ${ticket.initial}.`}
                                    fileName={`Kroegentocht-Ticket-${ticket.name}`}
                                    label="Download Ticket"
                                    fullWidth
                                />
                            </Stack>
                        </Paper>
                    ))}
                </SimpleGrid>
            </Stack>
        </Card>
    );
}
