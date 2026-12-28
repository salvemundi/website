import type { Metadata } from 'next';
import { Container, Divider, Group, Paper, Stack, Text } from '@mantine/core';
import { PageHeader } from '@/shared/ui/PageHeader';
import CommitteeManagementIsland from '@/components/islands/beheer/commissies/CommitteeManagementIsland';
import { getCommittees, getCommitteeMembers, countUniqueCommitteeMembers } from '@/server/queries/commissies/beheer-commissies.queries';
import { isCommitteeGroup, isTeamGroup } from '@/shared/lib/permissions';
import { COMMITTEES } from '@salvemundi/validations/permissions';
import { guardBeheerPage } from '@/server/auth/beheer-page-guard';

export const metadata: Metadata = {
    title: 'Commissies Beheer | SV Salve Mundi'
};

export default async function CommissiesBeheerPage() {
    await guardBeheerPage('commissies');
    const [committees, totalUniqueMembers] = await Promise.all([
        getCommittees().catch(() => []),
        countUniqueCommitteeMembers().catch(() => 0),
    ]);

    const committeeGroups = committees.filter(isCommitteeGroup);
    const teamGroups = committees.filter(isTeamGroup);

    const firstCommittee =
        committeeGroups.find(
            (c) => c.azure_group_id === COMMITTEES.BESTUUR || c.name.toLowerCase().includes('bestuur')
        ) ??
        committeeGroups.at(0) ??
        teamGroups.at(0);
    const initialMembers = firstCommittee ? await getCommitteeMembers(firstCommittee.id.toString()).catch(() => []) : [];

    return (
        <Container size="xl" py="lg">
            <Stack gap="lg">
                <PageHeader
                    title="Commissies & Teams"
                    backHref="/beheer"
                    actions={
                        <Paper withBorder px="md" py="xs" visibleFrom="md">
                            <Group gap="md" wrap="nowrap">
                                <Stack gap={2} align="center" px={4}>
                                    <Text size="xs" c="dimmed" fw={600} lh={1}>Commissies</Text>
                                    <Text size="sm" fw={700} lh={1}>{committeeGroups.length}</Text>
                                </Stack>
                                <Divider orientation="vertical" />
                                <Stack gap={2} align="center" px={4}>
                                    <Text size="xs" c="dimmed" fw={600} lh={1}>Teams</Text>
                                    <Text size="sm" fw={700} lh={1}>{teamGroups.length}</Text>
                                </Stack>
                                <Divider orientation="vertical" />
                                <Stack gap={2} align="center" px={4}>
                                    <Text size="xs" c="dimmed" fw={600} lh={1}>Commissieleden</Text>
                                    <Text size="sm" fw={700} lh={1}>{totalUniqueMembers}</Text>
                                </Stack>
                            </Group>
                        </Paper>
                    }
                />

                <CommitteeManagementIsland
                    initialCommittees={committees}
                    initialMembers={initialMembers}
                    initialSelectedId={firstCommittee?.id ?? null}
                />
            </Stack>
        </Container>
    );
}
