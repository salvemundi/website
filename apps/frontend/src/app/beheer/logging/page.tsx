import BackButton from '@/components/ui/BackButton';
import { Container, Group, Stack, Title } from '@mantine/core';
import BeheerGuard from '@/components/ui/beheer/BeheerGuard';
import BeheerUnauthorized from '@/components/ui/beheer/BeheerUnauthorized';
import AuditLogIsland from '@/components/islands/beheer/AuditLogIsland';
import { getEnrichedSession } from '@/server/auth/auth-utils';
import { canAccess } from '@/shared/lib/permissions';
import {
    getAlertGroupsAction,
    getAuditSettingsAction,
    getLoggingOverviewAction,
    getPendingSignupsAction,
    getStructuredLogsAction,
} from '@/server/actions/infrastructure/audit.actions';

const GUARD_TITLE = 'Audit Logboek';
const GUARD_DESCRIPTION = 'Deze systeemfunctie is exclusief gereserveerd voor de ICT-commissie.';

export default async function AuditLoggingPage() {
    const session = await getEnrichedSession();
    if (!session || !canAccess(session.user.committees, 'logging')) {
        return (
            <BeheerGuard
                feature="logging"
                title={GUARD_TITLE}
                description={GUARD_DESCRIPTION}
            >
                <Container size="xl" py="lg">
                    <BeheerUnauthorized
                        title={GUARD_TITLE}
                        description={GUARD_DESCRIPTION}
                    />
                </Container>
            </BeheerGuard>
        );
    }

    const [
        overviewRes,
        alertsRes,
        auditRes,
        healthRes,
        telemetryRes,
        signupsRes,
        settingsRes,
    ] = await Promise.all([
        getLoggingOverviewAction('14d', 'prod'),
        getAlertGroupsAction({ environment: 'prod', includeResolved: false }),
        getStructuredLogsAction({ environment: 'prod', stream: 'audit', limit: 50, offset: 0 }),
        getStructuredLogsAction({ environment: 'prod', stream: 'health', limit: 50, offset: 0 }),
        getStructuredLogsAction({ environment: 'prod', stream: 'telemetry', limit: 50, offset: 0 }),
        getPendingSignupsAction(),
        getAuditSettingsAction(),
    ]);

    const initialData = {
        overview: overviewRes.success ? overviewRes.data : null,
        alerts: alertsRes.success ? alertsRes.data : { groups: [], openCount: 0 },
        auditLogs: auditRes.success ? { logs: auditRes.data.logs, total: auditRes.data.totalCount } : { logs: [], total: 0 },
        healthLogs: healthRes.success ? { logs: healthRes.data.logs, total: healthRes.data.totalCount } : { logs: [], total: 0 },
        telemetryLogs: telemetryRes.success ? { logs: telemetryRes.data.logs, total: telemetryRes.data.totalCount } : { logs: [], total: 0 },
        signups: signupsRes.success ? signupsRes.data : [],
        manualApproval: settingsRes.success ? settingsRes.data.manual_approval : false,
    };

    return (
        <BeheerGuard
            feature="logging"
            title={GUARD_TITLE}
            description={GUARD_DESCRIPTION}
        >
            <Container size="xl" py="lg">
                <Stack gap="lg">
                    <Group gap="md" wrap="wrap">
                        <BackButton href="/beheer" />
                        <Title order={1} size="h2" c="brand">
                            Logboek &amp; Monitoring
                        </Title>
                    </Group>

                    <AuditLogIsland initialData={initialData} />
                </Stack>
            </Container>
        </BeheerGuard>
    );
}
