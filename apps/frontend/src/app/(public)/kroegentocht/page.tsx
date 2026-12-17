export const dynamic = 'force-dynamic';

import { MapPin, Calendar, Clock, Users, Mail } from 'lucide-react';
import { Box, Card, Container, Divider, Grid, GridCol, Stack, Text, ThemeIcon, Title, VisuallyHidden } from '@mantine/core';
import { getKroegentochtEvent, getKroegentochtTickets } from '@/server/actions/events/kroegentocht/kroegentocht-public.actions';
import { type PubCrawlTicket } from '@salvemundi/validations/schema/pub-crawl.zod';
import { getEnrichedSession } from '@/server/auth/auth-utils';
import { ObfuscatedEmail } from '@/components/ui/security/ObfuscatedEmail';
import { formatDate } from '@/shared/lib/utils/date';
import PublicPageShell from '@/components/ui/layout/PublicPageShell';
import { MetadataList } from '@/shared/ui/MetadataList';
import KroegentochtFormIsland from '@/components/islands/kroegentocht/KroegentochtFormIsland';
import KroegentochtTicketsIsland from '@/components/islands/kroegentocht/KroegentochtTicketsIsland';
import { KroegentochtMyTicketsCard } from '@/components/islands/kroegentocht/KroegentochtTicketLinks';
import { getMyKroegentochtTickets } from '@/server/actions/events/kroegentocht/kroegentocht-tickets.actions';

export const metadata = {
    title: 'Kroegentocht | Salve Mundi',
    description: 'Schrijf je in voor de gezelligste kroegentocht van Eindhoven!'
};

async function RegistrationSection() {
    const [event, session] = await Promise.all([
        getKroegentochtEvent(),
        getEnrichedSession()
    ]);

    if (!event) {
        return (
            <Card padding="xl">
                <Stack align="center" ta="center" gap="md">
                    <ThemeIcon size="xl">
                        <Calendar size={32} />
                    </ThemeIcon>
                    <Title order={2} size="h3" c="brand">
                        Geen actieve Kroegentocht
                    </Title>
                    <Text c="dimmed">
                        Er is momenteel geen kroegentocht gepland waarvoor je je kunt inschrijven.
                    </Text>
                </Stack>
            </Card>
        );
    }

    if (!event.show) {
        return (
            <Card padding="xl">
                <Stack align="center" ta="center" gap="sm">
                    <Title order={2} size="h3">{event.name}</Title>
                    <Text c="dimmed" fs="italic">
                        {event.disabled_message || 'De inschrijvingen voor de kroegentocht zijn momenteel gesloten.'}
                    </Text>
                </Stack>
            </Card>
        );
    }

    const formattedDate = formatDate(event.date);

    return (
        <Grid gap="xl" align="flex-start">
            <GridCol span={{ base: 12, lg: 6 }}>
                <KroegentochtFormIsland event={event} initialUser={session?.user} />
            </GridCol>

            <GridCol span={{ base: 12, lg: 6 }}>
                <Stack gap="xl" py={{ base: 0, lg: 'xs' }}>
                    <Box component="section">
                        <Stack gap="sm">
                            <Title order={2} size="h3" c="brand">
                                Over de Kroegentocht
                            </Title>
                            <Stack gap="sm">
                                {event.description ? (
                                    event.description.split('\n').map((p: string, i: number) => (
                                        <Text key={i} c="dimmed">{p}</Text>
                                    ))
                                ) : (
                                    <>
                                        <Text c="dimmed">
                                            De Kroegentocht is een van de grootste activiteiten van Salve Mundi.
                                        </Text>
                                        <Text c="dimmed">
                                            Dit is een fantastische kans om verschillende kroegen te bezoeken, nieuwe mensen te ontmoeten en een onvergetelijke avond te beleven met andere studenten en verenigingen.
                                        </Text>
                                    </>
                                )}
                            </Stack>
                        </Stack>
                    </Box>

                    <Divider />

                    <Box component="section">
                        <Stack gap="md">
                            <Title order={2} size="h3" c="brand">
                                Activiteit Details
                            </Title>
                            <MetadataList
                                items={[
                                    {
                                        label: 'Datum',
                                        value: formattedDate,
                                        icon: <Clock size={16} />,
                                    },
                                    {
                                        label: 'Locatie',
                                        value: 'Stratumseind',
                                        icon: <MapPin size={16} />,
                                    },
                                    {
                                        label: 'Organisatie',
                                        value: 'Salve Mundi / FPSA',
                                        icon: <Users size={16} />,
                                    },
                                    {
                                        label: 'Contact',
                                        value: (
                                            <Text span fw={600} c="brand">
                                                <ObfuscatedEmail email={event.email || 'ict@salvemundi.nl'} showIcon={false} />
                                            </Text>
                                        ),
                                        icon: <Mail size={16} />,
                                    },
                                ]}
                            />
                        </Stack>
                    </Box>

                    <Divider />

                    <Box component="section">
                        <Stack gap="md">
                            <Title order={2} size="h3" c="brand">
                                Belangrijke Info
                            </Title>
                            <MetadataList
                                items={[
                                    {
                                        label: 'Lidmaatschap',
                                        value: (
                                            <>
                                                Je hoeft <Text span fw={700}>geen lid</Text> te zijn om deel te nemen.
                                            </>
                                        ),
                                    },
                                    {
                                        label: 'Bevestiging',
                                        value: 'Je ontvangt een bevestigingsmail na inschrijving.',
                                    },
                                    {
                                        label: 'Leeftijd',
                                        value: 'Minimumleeftijd voor deelname is 18 jaar.',
                                    },
                                ]}
                            />
                        </Stack>
                    </Box>
                </Stack>
            </GridCol>
        </Grid>
    );
}

export default async function KroegentochtPage() {
    const session = await getEnrichedSession();
    const user = session?.user;

    let tickets: PubCrawlTicket[] = [];
    if (user?.email) {
        tickets = await getKroegentochtTickets().catch(() => []);
    }
    // Gasten (zonder account) zien hun tickets terug via de cookie (14 dagen).
    const myTickets = await getMyKroegentochtTickets();

    return (
        <PublicPageShell>
            <VisuallyHidden component="h1">Kroegentocht</VisuallyHidden>
            <Container size="xl" py="xl">
                <Stack gap="xl">
                    {user?.email && tickets.length > 0 && (
                        <KroegentochtTicketsIsland initialTickets={tickets} userEmail={user.email} />
                    )}

                    <KroegentochtMyTicketsCard items={myTickets} />

                    <RegistrationSection />
                </Stack>
            </Container>
        </PublicPageShell>
    );
}
