import { Check } from 'lucide-react';
import { Paper, Stack, Text, ThemeIcon, Title } from '@mantine/core';

interface RegistrationSuccessProps {
    isLoggedIn: boolean;
    email?: string;
    isWaitlist?: boolean;
}

export function RegistrationSuccess({
    isLoggedIn,
    email,
    isWaitlist = false,
}: RegistrationSuccessProps) {
    return (
        <Paper
            p="xl"
            withBorder
            ta="center"
            style={{
                backgroundColor: 'var(--surface-subtle)',
                borderColor: 'var(--surface-subtle-border)',
            }}
        >
            <Stack align="center" gap="md" py="sm">
                <ThemeIcon size="xl" color={isWaitlist ? 'accent' : 'success'}>
                    <Check size={28} strokeWidth={3} />
                </ThemeIcon>
                <Title order={3} size="h3" c="brand">
                    {isWaitlist ? 'Je staat op de wachtlijst' : 'Aanmelding ontvangen'}
                </Title>
                <Text size="sm" c="dimmed" maw={360}>
                    {isLoggedIn
                        ? 'Bedankt voor je aanmelding. Je persoonlijke status wordt nu bijgewerkt.'
                        : `Bedankt voor je aanmelding. Check je mail (${email || 'jouw e-mailadres'}) voor de bevestiging en vervolgstappen.`}
                </Text>
            </Stack>
        </Paper>
    );
}
