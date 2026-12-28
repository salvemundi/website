'use client';

import { useMemo, useState } from 'react';
import {
    Badge,
    Card,
    Checkbox,
    Divider,
    Group,
    Progress,
    Stack,
    Text,
    Title,
    UnstyledButton,
} from '@mantine/core';
import { formatDate } from '@/shared/lib/utils/date';
import {
    calculatePaybackSummary,
    formatEuroAmount,
    type PaybackActivityItem,
} from '@/shared/lib/conversion-ux';

interface MembershipPaybackCalculatorIslandProps {
    activities: PaybackActivityItem[];
}

export default function MembershipPaybackCalculatorIsland({
    activities,
}: MembershipPaybackCalculatorIslandProps) {
    const [selectedIds, setSelectedIds] = useState<string[]>([]);

    const summary = useMemo(
        () => calculatePaybackSummary(activities, selectedIds),
        [activities, selectedIds]
    );

    const toggleActivity = (id: string) => {
        setSelectedIds((prev) =>
            prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
        );
    };

    const hasPastFallback = activities.some((item) => item.isPast);

    return (
        <Card padding="xl">
            <Stack gap="md">
                <Stack gap={4}>
                    <Title order={2} size="h3" c="brand">
                        Verdien je {formatEuroAmount(summary.targetAmount)} terug
                    </Title>
                    <Text size="sm" c="dimmed">
                        Vink aan waar je heen wilt en zie direct hoeveel ledenkorting je bespaart.
                    </Text>
                </Stack>

                <Stack gap="xs">
                    <Group justify="space-between" align="baseline" wrap="wrap" gap="xs">
                        <Text size="sm" fw={600}>
                            Bespaard: {formatEuroAmount(summary.totalSavings)} van {formatEuroAmount(summary.targetAmount)}
                        </Text>
                        <Text size="xs" fw={600} c={summary.isEarnedBack ? 'success' : 'dimmed'}>
                            {summary.isEarnedBack
                                ? 'Terugverdiend'
                                : `Nog ${formatEuroAmount(summary.remainingAmount)} te gaan`}
                        </Text>
                    </Group>

                    <Progress
                        value={summary.progressPercent}
                        color={summary.isEarnedBack ? 'success' : 'brand'}
                        size="md"
                        aria-label="Voortgang terugverdienen lidmaatschap"
                    />

                    {summary.isEarnedBack ? (
                        <Text size="sm" fw={600} c="success">
                            Met deze activiteiten verdien je je lidmaatschap al terug.
                        </Text>
                    ) : summary.selectedOnlyMembersCount > 0 && summary.totalSavings === 0 ? (
                        <Text size="xs" c="dimmed">
                            Deze selectie bevat alleen-voor-leden activiteiten. Vink ook een activiteit met ledenkorting aan om je besparing te zien.
                        </Text>
                    ) : null}

                    {summary.selectedOnlyMembersCount > 0 && summary.totalSavings > 0 && (
                        <Text size="xs" c="dimmed">
                            Daarnaast krijg je toegang tot {summary.selectedOnlyMembersCount}{' '}
                            {summary.selectedOnlyMembersCount === 1 ? 'alleen-voor-leden activiteit' : 'alleen-voor-leden activiteiten'}.
                        </Text>
                    )}
                </Stack>

                <Divider />

                {activities.length === 0 ? (
                    <Text size="sm" c="dimmed">
                        Zodra de volgende activiteiten op de agenda staan, reken je hier direct je ledenkorting uit. Als lid betaal je meestal minder voor borrels, feesten en workshops bij Fontys ICT.
                    </Text>
                ) : (
                    <Stack gap="xs">
                        {activities.map((activity) => {
                            const checked = selectedIds.includes(activity.id);
                            const dateLabel = formatDate(activity.eventDate, 'd MMM');

                            return (
                                <UnstyledButton
                                    key={activity.id}
                                    type="button"
                                    onClick={() => toggleActivity(activity.id)}
                                    py="xs"
                                    px="sm"
                                    mih={44}
                                    style={{
                                        borderRadius: 'var(--mantine-radius-sm)',
                                        border: checked
                                            ? '1px solid var(--mantine-color-brand-filled)'
                                            : '1px solid var(--mantine-color-default-border)',
                                        width: '100%',
                                    }}
                                >
                                    <Group justify="space-between" align="center" wrap="nowrap" gap="sm">
                                        <Group gap="sm" wrap="nowrap" style={{ minWidth: 0, flex: 1 }}>
                                            <Checkbox
                                                checked={checked}
                                                onChange={() => undefined}
                                                tabIndex={-1}
                                                aria-hidden="true"
                                                styles={{ input: { cursor: 'pointer' } }}
                                            />
                                            <Stack gap={2} style={{ minWidth: 0, flex: 1 }}>
                                                <Group gap="xs" wrap="wrap">
                                                    <Text size="sm" fw={600} lineClamp={1}>
                                                        {activity.name}
                                                    </Text>
                                                    {activity.isPast && (
                                                        <Badge size="xs" variant="light" color="brand">
                                                            Eerder dit jaar
                                                        </Badge>
                                                    )}
                                                </Group>
                                                <Text size="xs" c="dimmed">
                                                    {dateLabel}
                                                    {activity.onlyMembers
                                                        ? ' · Alleen voor leden'
                                                        : ` · Leden ${activity.priceMembers === 0 ? 'gratis' : formatEuroAmount(activity.priceMembers)} i.p.v. ${formatEuroAmount(activity.priceNonMembers)}`}
                                                </Text>
                                            </Stack>
                                        </Group>

                                        {activity.onlyMembers ? (
                                            <Badge size="sm" variant="light" color="accent" style={{ flexShrink: 0 }}>
                                                Alleen voor leden
                                            </Badge>
                                        ) : activity.savings !== null ? (
                                            <Text size="sm" fw={700} c="success" style={{ flexShrink: 0 }}>
                                                +{formatEuroAmount(activity.savings)}
                                            </Text>
                                        ) : null}
                                    </Group>
                                </UnstyledButton>
                            );
                        })}

                        {hasPastFallback && (
                            <Text size="xs" c="dimmed">
                                Activiteiten met het label &apos;Eerder dit jaar&apos; zijn echte voorbeelden uit dit studiejaar.
                            </Text>
                        )}
                    </Stack>
                )}

                <Divider />

                <Text size="xs" c="dimmed">
                    Ga je na je inschrijving in een commissie? Dan betaal je vanaf je volgende verlenging €10/jaar en het is goed voor je netwerk en CV.
                </Text>
            </Stack>
        </Card>
    );
}
