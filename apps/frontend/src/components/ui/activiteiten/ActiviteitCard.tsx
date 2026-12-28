import React from 'react';
import { type Activiteit } from '@salvemundi/validations/schema/activity.zod';
import { Calendar, Tag, ChevronRight, Users } from 'lucide-react';
import Link from '@/components/ui/Link';
import { Anchor, Card, Group, Stack, Text, ThemeIcon } from '@mantine/core';
import { formatDateRange } from '@/shared/lib/utils/date';
import {
    getActivitySocialProof,
    getMemberDiscountInfo,
    isActivityClosedOrPast,
} from '@/shared/lib/conversion-ux';

interface ActiviteitCardProps {
    activity?: Activiteit;
    title?: string;
    category?: string;
    date?: string;
    href?: string;
    isMember?: boolean;
}

export const ActiviteitCard: React.FC<ActiviteitCardProps> = ({
    activity,
    title,
    category,
    date,
    href = '#',
    isMember = false,
}) => {
    const displayTitle = title || activity?.name;

    const rawCategory =
        category ||
        (activity as (Activiteit & { category?: string }) | undefined)?.category ||
        (activity as (Activiteit & { committee_name?: string }) | undefined)?.committee_name;
    const cleanCategory = (name?: string) => {
        if (!name || name === 'S.V. Salve Mundi') return 'S.V. Salve Mundi';
        return name.replace(/\s*(\|\||[-–—])\s*SALVE MUNDI\s*$/gi, '').trim() || name;
    };
    const displayCategory = cleanCategory(rawCategory);

    const displayDate = date || formatDateRange(activity?.event_date, activity?.event_date_end);
    const isClosedOrPast = activity ? isActivityClosedOrPast(activity) : false;
    const socialProof = getActivitySocialProof(activity?.signup_count, activity?.max_sign_ups, {
        showSignupCounter: activity?.show_signup_counter,
        thresholdType: activity?.signup_counter_threshold_type,
        thresholdValue: activity?.signup_counter_threshold_value,
        isPastOrClosed: isClosedOrPast,
    });
    const memberDiscount = getMemberDiscountInfo(
        activity?.price_members,
        activity?.price_non_members,
        activity?.only_members,
        {
            isActiveMember: isMember,
            isPastOrClosed: isClosedOrPast,
        }
    );

    return (
        <Anchor component={Link} href={href} prefetch={false} underline="never" h="100%">
            <Card h="100%">
                <Stack justify="space-between" h="100%" gap="md">
                    <Stack gap="xs">
                        <Group gap="xs">
                            <Text span c="brand" lh={1}>
                                <Tag size={16} />
                            </Text>
                            <Text span size="xs" fw={700} c="brand">
                                {displayCategory}
                            </Text>
                        </Group>

                        <Text size="xl" fw={900} lineClamp={2}>
                            {displayTitle}
                        </Text>

                        {(socialProof || memberDiscount) && (
                            <Stack gap={4} pt={2}>
                                {socialProof && (
                                    <Group gap={6} wrap="nowrap">
                                        <Text span c="dimmed" lh={1}>
                                            <Users size={14} />
                                        </Text>
                                        <Text size="xs" c="dimmed">
                                            {socialProof}
                                        </Text>
                                    </Group>
                                )}
                                {memberDiscount && (
                                    <Text size="xs" fw={600} c="success">
                                        {memberDiscount.label}
                                    </Text>
                                )}
                            </Stack>
                        )}
                    </Stack>

                    <Group justify="space-between" pt="sm">
                        <Group gap="xs">
                            <Text span c="brand" lh={1}>
                                <Calendar size={16} />
                            </Text>
                            <Text span size="xs" fw={600} c="dimmed">
                                {displayDate}
                            </Text>
                        </Group>

                        <ThemeIcon size="sm">
                            <ChevronRight size={14} />
                        </ThemeIcon>
                    </Group>
                </Stack>
            </Card>
        </Anchor>
    );
};
