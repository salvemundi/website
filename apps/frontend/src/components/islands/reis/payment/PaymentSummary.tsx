import { CreditCard } from 'lucide-react';
import { Card, Divider, Group, NumberFormatter, Stack, Text, Title } from '@mantine/core';
import { getPaymentSummaryLabels, type TripPricingResult } from '@/lib/reis';

interface PaymentSummaryProps {
    pricing: TripPricingResult;
    paymentType: 'deposit' | 'final';
    hideHeader?: boolean;
}

export function PaymentSummary({ pricing, paymentType, hideHeader = false }: PaymentSummaryProps) {
    const labels = getPaymentSummaryLabels(paymentType, pricing.depositPaid);

    return (
        <Stack gap="xl">
            {!hideHeader && (
                <Stack gap={4}>
                    <Group gap="sm">
                        <Text span c="brand" lh={1}>
                            <CreditCard size={26} />
                        </Text>
                        <Title order={2} size="h2">
                            Betalingssamenvatting
                        </Title>
                    </Group>
                    <Text size="sm" c="dimmed">
                        Controleer je gegevens en het bedrag voordat je doorgaat naar betalen.
                    </Text>
                    <Divider mt="sm" />
                </Stack>
            )}

            <Stack gap="md">
                <Card padding="lg" withBorder shadow="sm">
                    <Stack gap="sm">
                        <Group justify="space-between" gap="sm" wrap="nowrap">
                            <Text size="sm" c="dimmed">
                                Basisprijs reis
                            </Text>
                            <Text size="sm" fw={700}>
                                <NumberFormatter
                                    value={pricing.base}
                                    prefix="€ "
                                    decimalScale={2}
                                    fixedDecimalScale
                                    decimalSeparator=","
                                    thousandSeparator="."
                                />
                            </Text>
                        </Group>

                        {pricing.discount > 0 && (
                            <Group justify="space-between" gap="sm" wrap="nowrap">
                                <Text size="sm" c="success">
                                    Reiscommissie-korting
                                </Text>
                                <Text size="sm" fw={700} c="success">
                                    -{' '}
                                    <NumberFormatter
                                        value={pricing.discount}
                                        prefix="€ "
                                        allowNegative={false}
                                        decimalScale={2}
                                        fixedDecimalScale
                                        decimalSeparator=","
                                        thousandSeparator="."
                                    />
                                </Text>
                            </Group>
                        )}

                        {pricing.actPrice > 0 && (
                            <Group justify="space-between" gap="sm" wrap="nowrap">
                                <Text size="sm" c="dimmed">
                                    Optionele activiteiten
                                </Text>
                                <Text size="sm" fw={700}>
                                    <NumberFormatter
                                        value={pricing.actPrice}
                                        prefix="+ € "
                                        decimalScale={2}
                                        fixedDecimalScale
                                        decimalSeparator=","
                                        thousandSeparator="."
                                    />
                                </Text>
                            </Group>
                        )}

                        <Divider />

                        <Group justify="space-between" gap="sm" wrap="nowrap">
                            <Text size="xs" fw={700} tt="uppercase">
                                Totaalbedrag
                            </Text>
                            <Text size="xl" fw={700}>
                                <NumberFormatter
                                    value={pricing.total}
                                    prefix="€ "
                                    decimalScale={2}
                                    fixedDecimalScale
                                    decimalSeparator=","
                                    thousandSeparator="."
                                />
                            </Text>
                        </Group>

                        {labels.showDepositDeduction && (
                            <Group justify="space-between" gap="sm" wrap="nowrap">
                                <Text size="sm" c="success">
                                    Reeds voldaan (aanbetaling)
                                </Text>
                                <Text size="sm" fw={700} c="success">
                                    -{' '}
                                    <NumberFormatter
                                        value={pricing.deposit}
                                        prefix="€ "
                                        allowNegative={false}
                                        decimalScale={2}
                                        fixedDecimalScale
                                        decimalSeparator=","
                                        thousandSeparator="."
                                    />
                                </Text>
                            </Group>
                        )}
                    </Stack>
                </Card>

                <Card
                    padding="xl"
                    shadow="md"
                    style={{
                        backgroundColor: 'var(--mantine-color-brand-filled)',
                        color: 'var(--mantine-color-white)',
                    }}
                >
                    <Group justify="space-between" align="flex-end" wrap="wrap" gap="md">
                        <Stack gap={4} miw={0}>
                            <Text size="xs" fw={700} tt="uppercase" c="white" style={{ opacity: 0.9 }}>
                                {labels.dueLabel}
                            </Text>
                            <Title order={2} fz={{ base: '2rem', sm: '2.75rem' }} lh={1.1} c="white">
                                <NumberFormatter
                                    value={pricing.toPayNow}
                                    prefix="€ "
                                    decimalScale={2}
                                    fixedDecimalScale
                                    decimalSeparator=","
                                    thousandSeparator="."
                                />
                            </Title>
                        </Stack>
                        <CreditCard size={40} style={{ opacity: 0.3, flexShrink: 0 }} aria-hidden="true" />
                    </Group>
                </Card>
            </Stack>
        </Stack>
    );
}
