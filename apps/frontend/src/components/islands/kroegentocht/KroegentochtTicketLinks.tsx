'use client';

import { useCallback, useEffect, useState } from 'react';
import { ArrowRight, FileDown, MessageCircle, RefreshCw, Ticket } from 'lucide-react';
import {
    Button,
    Card,
    Group,
    Modal,
    Paper,
    SimpleGrid,
    Stack,
    Text,
    ThemeIcon,
    Title,
} from '@mantine/core';
import {
    claimKroegentochtTickets,
    type MyKroegTickets,
} from '@/server/actions/events/kroegentocht/kroegentocht-tickets.actions';

export function KroegentochtTicketButtons({ tickets }: { tickets: MyKroegTickets }) {
    return (
        <Stack gap="sm">
            {tickets.whatsappUrl && (
                <Button
                    component="a"
                    href={tickets.whatsappUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    fullWidth
                    size="md"
                    leftSection={<MessageCircle size={16} />}
                    rightSection={<ArrowRight size={16} />}
                >
                    Join de WhatsApp community
                </Button>
            )}
            <Button
                component="a"
                href={tickets.pdfUrl}
                download
                variant={tickets.whatsappUrl ? 'light' : 'filled'}
                fullWidth
                size="md"
                leftSection={<FileDown size={16} />}
            >
                Download tickets (PDF met QR-code{tickets.names.length === 1 ? '' : 's'})
            </Button>
        </Stack>
    );
}

export function KroegentochtMyTicketsCard({ items }: { items: MyKroegTickets[] }) {
    if (items.length === 0) return null;

    return (
        <Card component="section" padding="xl">
            <Stack gap="lg">
                <Stack gap={4}>
                    <Group gap="sm">
                        <ThemeIcon size="lg">
                            <Ticket size={20} />
                        </ThemeIcon>
                        <Title order={2} size="h3" c="brand">
                            Jouw kroegentocht-tickets
                        </Title>
                    </Group>
                    <Text size="sm" c="dimmed">
                        Je bent ingeschreven! Hier vind je de WhatsApp-community en je tickets terug.
                    </Text>
                </Stack>

                <SimpleGrid cols={{ base: 1, md: 2 }} spacing="lg">
                    {items.map((item) => (
                        <Paper key={item.signupId} withBorder p="md">
                            <Stack gap="md">
                                <Stack gap={2}>
                                    <Text size="xs" fw={700} tt="uppercase" c="dimmed">
                                        {item.eventName}
                                    </Text>
                                    <Text size="sm" fw={600}>
                                        {item.names.join(', ')}
                                    </Text>
                                </Stack>
                                <KroegentochtTicketButtons tickets={item} />
                            </Stack>
                        </Paper>
                    ))}
                </SimpleGrid>
            </Stack>
        </Card>
    );
}

const MAX_TICKET_CLAIM_ATTEMPTS = 3;
const TICKET_CLAIM_RETRY_DELAY_MS = 1500;

export function KroegentochtClaimTicketsPopup({
    signupId,
    token,
    isPaid,
}: {
    signupId?: number;
    token?: string;
    isPaid: boolean;
}) {
    const [tickets, setTickets] = useState<MyKroegTickets | null>(null);
    const [isOpen, setIsOpen] = useState(true);
    const [claimFailed, setClaimFailed] = useState(false);
    const [isRetrying, setIsRetrying] = useState(false);
    const [retryCycle, setRetryCycle] = useState(0);

    useEffect(() => {
        if (!isPaid || !signupId || !token) return undefined;
        const state = { cancelled: false };
        let timeoutId: ReturnType<typeof setTimeout> | null = null;
        let attempts = 0;

        setClaimFailed(false);
        setIsRetrying(true);

        const tryClaim = async () => {
            attempts += 1;
            try {
                const res = await claimKroegentochtTickets(signupId, token);
                if (state.cancelled) return;
                if (res.status === 'ok') {
                    setTickets(res.tickets);
                    setIsRetrying(false);
                    setClaimFailed(false);
                    return;
                }
                if (res.status === 'pending' && attempts < MAX_TICKET_CLAIM_ATTEMPTS) {
                    timeoutId = setTimeout(() => {
                        void tryClaim();
                    }, TICKET_CLAIM_RETRY_DELAY_MS);
                    return;
                }
            } catch {
                if (state.cancelled) return;
            }

            setIsRetrying(false);
            setClaimFailed(true);
        };

        void tryClaim();
        return () => {
            state.cancelled = true;
            if (timeoutId !== null) {
                clearTimeout(timeoutId);
            }
        };
    }, [isPaid, signupId, token, retryCycle]);

    const handleManualRetry = useCallback(() => {
        setRetryCycle((prev) => prev + 1);
    }, []);

    if (!isPaid || !signupId || !token) return null;

    if (claimFailed && !tickets) {
        return (
            <Stack align="center" mt="md">
                <Button
                    type="button"
                    variant="light"
                    color="brand"
                    loading={isRetrying}
                    leftSection={<RefreshCw size={16} />}
                    onClick={handleManualRetry}
                >
                    Tickets opnieuw ophalen
                </Button>
            </Stack>
        );
    }

    if (!tickets || !isOpen) return null;

    return (
        <Modal
            opened={isOpen}
            onClose={() => setIsOpen(false)}
            centered
            size="sm"
            withCloseButton
            aria-label="Je bent ingeschreven!"
        >
            <Stack gap="md">
                <ThemeIcon size="lg">
                    <Ticket size={24} />
                </ThemeIcon>

                <Stack gap="xs">
                    <Title order={3} size="h4">
                        Je bent ingeschreven!
                    </Title>
                    <Text size="sm" c="dimmed">
                        Join de WhatsApp-community voor routes, tijden en groepsindelingen, en
                        download je tickets. Je kunt deze links de komende 14 dagen ook terugvinden
                        op de kroegentocht-pagina.
                    </Text>
                </Stack>

                <KroegentochtTicketButtons tickets={tickets} />
            </Stack>
        </Modal>
    );
}
