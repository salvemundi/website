import Link from '@/components/ui/Link';
import { CheckCircle2, Home } from 'lucide-react';
import { Button, Stack, Text, ThemeIcon, Title } from '@mantine/core';
import { type Trip } from '@salvemundi/validations';

interface PaymentSuccessProps {
    trip: Trip;
}

export function PaymentSuccess({ trip }: PaymentSuccessProps) {
    return (
        <Stack align="center" gap="xl" py="xl" ta="center">
            <ThemeIcon size="xl" variant="light" color="success">
                <CheckCircle2 size={44} />
            </ThemeIcon>

            <Stack gap="sm" align="center">
                <Title order={2} size="h2" c="brand">
                    Keuzes opgeslagen
                </Title>
                <Text c="dimmed" maw={440}>
                    Je keuzes zijn succesvol verwerkt. Zodra de restbetaling voor <Text span fw={700}>{trip.name}</Text> wordt geopend, ontvang je van ons een e-mail om de betaling af te ronden.
                </Text>
            </Stack>

            <Button
                component={Link}
                href="/reis"
                size="md"
                leftSection={<Home size={18} />}
            >
                Terug naar reis
            </Button>
        </Stack>
    );
}
