'use client';

import { useCallback, useState } from 'react';
import { Divider, Group, Stack, Text } from '@mantine/core';
import { getWebshopPreorderStatusAction } from '@/server/actions/public/webshop-checkout.actions';
import { type PublicPreorderStatusDTO } from '@/server/queries/webshop/public-webshop.queries';
import { PaymentConfirmationView } from '@/shared/ui/PaymentConfirmationView';
import type { PaymentStatus } from '@/shared/lib/payment-status';

interface WebshopConfirmationClientProps {
    preorderId: number;
    accessToken?: string;
    transactionToken?: string;
    initialStatus: PaymentStatus;
    initialPreorder: PublicPreorderStatusDTO;
}

export function WebshopConfirmationClient({
    preorderId,
    accessToken,
    transactionToken,
    initialStatus,
    initialPreorder,
}: WebshopConfirmationClientProps) {
    const [preorder, setPreorder] = useState<PublicPreorderStatusDTO>(initialPreorder);

    const poll = useCallback(async (): Promise<PaymentStatus> => {
        const res = await getWebshopPreorderStatusAction(preorderId, accessToken, transactionToken);
        if (res.preorder) {
            setPreorder(res.preorder);
        }
        return res.status;
    }, [preorderId, accessToken, transactionToken]);

    const orderSummary = (
        <Stack gap="sm" w="100%" ta="left">
            {preorder.lines.map((line) => (
                <Stack key={line.id} gap="xs">
                    <Group justify="space-between" align="flex-start" wrap="nowrap">
                        <Stack gap={2}>
                            <Text fw={700} c="brand">{line.product_name_snapshot}</Text>
                            {line.variant_label_snapshot ? (
                                <Text size="sm" c="dimmed">
                                    {line.variant_label_snapshot} &middot; {line.quantity}x
                                </Text>
                            ) : null}
                            {Array.isArray(line.custom_field_values)
                                ? (line.custom_field_values as { label: string; value: string }[]).map((f) => (
                                      <Text key={f.label} size="sm" c="dimmed">
                                          {f.label}: {f.value}
                                      </Text>
                                  ))
                                : null}
                        </Stack>
                        <Text fw={700} c="brand">
                            €{(Number(line.unit_price) * line.quantity).toFixed(2)}
                        </Text>
                    </Group>
                    <Divider />
                </Stack>
            ))}

            <Group justify="space-between">
                <Text c="dimmed">
                    Totaalprijs {preorder.deposit_paid ? '(betaald)' : '(nog niet betaald)'}
                </Text>
                <Text fw={700} c="dimmed">
                    €{Number(preorder.subtotal_amount).toFixed(2)}
                </Text>
            </Group>
        </Stack>
    );

    return (
        <PaymentConfirmationView
            pageHeading={`Bestelling #${preorder.id}`}
            initialStatus={initialStatus}
            poll={poll}
            backHref="/merch"
            backLabel="Terug naar merch"
            paidTitle={`Bestelling #${preorder.id} betaald`}
            paidDescription="Je ontvangt per e-mail bericht zodra je bestelling klaarstaat om af te halen."
            pendingTitle={`Bestelling #${preorder.id} verwerken`}
            summaryContent={orderSummary}
            retryHref="/merch"
            retryLabel="Naar de webshop"
        />
    );
}
