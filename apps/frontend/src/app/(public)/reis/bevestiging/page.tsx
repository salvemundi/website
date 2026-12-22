import type { Metadata } from 'next';
import { CheckCircle2, XCircle } from 'lucide-react';
import { Card, Center, Container, Stack, Text, ThemeIcon, Title } from '@mantine/core';
import BackButton from '@/components/ui/BackButton';
import PaymentStatusIsland from '@/components/islands/activiteiten/PaymentStatusIsland';
import { getPaymentStatusAction } from '@/server/actions/events/reis/reis-payment.actions';
import PublicPageShell from '@/components/ui/layout/PublicPageShell';

export const metadata: Metadata = {
    title: 'Bevestiging Betaling | Salve Mundi',
};

interface PageProps {
    searchParams: Promise<{ id?: string; t?: string; tr?: string }>;
}

export default async function TripConfirmationPage({ searchParams }: PageProps) {
    const params = await searchParams;
    const token = params.tr || params.t;

    if (!token) {
        return (
            <PublicPageShell>
                <Container size="xs" py="xl">
                    <Center mih="70vh">
                        <Card w="100%" padding="xl" withBorder>
                            <Stack align="center" ta="center" gap="md">
                                <ThemeIcon size="xl" variant="light" color="error">
                                    <XCircle size={32} />
                                </ThemeIcon>
                                <Title order={1} size="h2" c="brand">
                                    Ongeldige status
                                </Title>
                                <Text c="dimmed">
                                    We kunnen de status van je betaling niet controleren zonder geldige betaalreferentie.
                                </Text>
                                <BackButton href="/reis" label="Terug naar reis" />
                            </Stack>
                        </Card>
                    </Center>
                </Container>
            </PublicPageShell>
        );
    }

    const statusRes = await getPaymentStatusAction(token);
    const initialStatus = statusRes.success ? statusRes.payment_status : 'loading';
    const isPaid = initialStatus === 'paid';

    return (
        <PublicPageShell>
            <Container size="sm" py="xl">
                <Stack gap="lg">
                    <BackButton href="/reis" label="Terug naar reis" w="fit-content" />
                    <Center mih="65vh">
                        {isPaid ? (
                            <Card w="100%" padding="xl" withBorder>
                                <Stack align="center" ta="center" gap="lg">
                                    <ThemeIcon size="xl" variant="light" color="success">
                                        <CheckCircle2 size={40} />
                                    </ThemeIcon>
                                    <Title order={1} size="h2" c="brand">
                                        Betaling geslaagd
                                    </Title>
                                    <Text c="dimmed" maw={380}>
                                        Je betaling is succesvol verwerkt. Je ontvangt binnen enkele minuten een bevestiging per e-mail.
                                    </Text>
                                    <BackButton href="/reis" size="md" label="Terug naar reis" />
                                </Stack>
                            </Card>
                        ) : (
                            <PaymentStatusIsland
                                mollieId={token}
                                initialStatus={initialStatus}
                                returnUrl="/reis"
                                returnText="Terug naar reis"
                                successText="Je betaling is succesvol verwerkt. Je ontvangt binnen enkele minuten een bevestiging per e-mail."
                            />
                        )}
                    </Center>
                </Stack>
            </Container>
        </PublicPageShell>
    );
}
