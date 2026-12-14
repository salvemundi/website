import { type Metadata } from 'next';
import { Container, Grid, GridCol, Stack } from '@mantine/core';
import { getSyncStatusAction } from '@/server/actions/infrastructure/azure-sync/sync-monitoring.actions';
import { SyncProvider } from '@/components/islands/beheer/sync/SyncContext';
import SyncHeaderIsland from '@/components/islands/beheer/sync/SyncHeaderIsland';
import SyncControlIsland from '@/components/islands/beheer/sync/SyncControlIsland';
import SyncMonitorIsland from '@/components/islands/beheer/sync/SyncMonitorIsland';
import { guardBeheerPage } from '@/server/auth/beheer-page-guard';

export const metadata: Metadata = {
    title: 'Beheer Sync | SV Salve Mundi'
};

export default async function AzureSyncPage() {
    await guardBeheerPage('sync');
    const statusResult = await getSyncStatusAction();
    const initialStatus = statusResult.success ? statusResult.status : null;
    const initialError = statusResult.success ? null : statusResult.error;

    return (
        <Container size="xl" py="lg">
            <SyncProvider initialStatus={initialStatus} initialError={initialError}>
                <Stack gap="lg">
                    <SyncHeaderIsland />
                    <Grid gap="lg" align="flex-start">
                        <GridCol span={{ base: 12, lg: 4 }} pos={{ lg: 'sticky' }} top={{ lg: 32 }}>
                            <SyncControlIsland />
                        </GridCol>
                        <GridCol span={{ base: 12, lg: 8 }}>
                            <SyncMonitorIsland />
                        </GridCol>
                    </Grid>
                </Stack>
            </SyncProvider>
        </Container>
    );
}
