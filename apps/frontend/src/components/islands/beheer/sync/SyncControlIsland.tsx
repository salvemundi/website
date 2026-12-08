'use client';

import React from 'react';
import { RefreshCw, UserCheck, Users, X } from 'lucide-react';
import {
    Box,
    Button,
    Card,
    Chip,
    Divider,
    Group,
    SegmentedControl,
    Stack,
    Switch,
    Text,
    TextInput,
    ThemeIcon,
    Title,
} from '@mantine/core';
import { type AzureSyncField } from '@salvemundi/validations';
import { useSync } from './SyncContext';
import { SYNC_FIELD_OPTIONS, type SyncMode } from '@/shared/types/sync';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default function SyncControlIsland() {
    const {
        status,
        connectionError,
        isStartingSync,
        isStopping,
        isResetting,
        isUserSyncLoading,
        syncMode,
        setSyncMode,
        entraId,
        setEntraId,
        selectedSyncFields,
        setSelectedSyncFields,
        selectAllFields,
        clearAllFields,
        forceLink,
        setForceLink,
        activeOnly,
        setActiveOnly,
        forceSyncPhotos,
        setForceSyncPhotos,
        sendExpiryEmails,
        setSendExpiryEmails,
        convertUpn,
        setConvertUpn,
        ignoreGracePeriod,
        setIgnoreGracePeriod,
        handleFullSync,
        handleStopSync,
        handleResetSync,
        handleUserSync,
    } = useSync();

    const isBusy = isStartingSync || isStopping || isResetting || isUserSyncLoading;
    const isRunning = status.active;
    const controlsDisabled = isBusy || isRunning;
    const trimmedEntraId = entraId.trim();
    const isValidEntraId = trimmedEntraId.length > 0 && UUID_REGEX.test(trimmedEntraId);
    const entraIdError = trimmedEntraId.length > 0 && !isValidEntraId
        ? 'Voer een geldige UUID in (bijv. 00000000-0000-0000-0000-000000000000)'
        : undefined;
    const allFieldsSelected = selectedSyncFields.length === SYNC_FIELD_OPTIONS.length;
    const hasPhotoField = selectedSyncFields.includes('profile_photo');
    const hasLifecycleField =
        selectedSyncFields.includes('membership_status') ||
        selectedSyncFields.includes('membership_expiry');

    const toggles = [
        {
            key: 'activeOnly',
            label: 'Alleen actieve leden',
            description: 'Synchroniseer uitsluitend leden in Leden_Actief',
            value: activeOnly,
            setValue: setActiveOnly,
            disabled: false,
            color: undefined as 'accent' | undefined,
        },
        {
            key: 'forceLink',
            label: 'Forceer Entra-koppeling',
            description: 'Koppel bestaande accounts zonder Entra ID op basis van e-mailadres',
            value: forceLink,
            setValue: setForceLink,
            disabled: false,
            color: undefined as 'accent' | undefined,
        },
        {
            key: 'convertUpn',
            label: 'Automatische UPN-conversie',
            description: 'Plan @lid.salvemundi.nl / @salvemundi.nl wijziging o.b.v. commissies',
            value: convertUpn,
            setValue: setConvertUpn,
            disabled: false,
            color: undefined as 'accent' | undefined,
        },
        {
            key: 'forceSyncPhotos',
            label: 'Forceer profielfoto\'s',
            description: 'Upload profielfoto\'s opnieuw, ook wanneer ze ongewijzigd zijn',
            value: hasPhotoField && forceSyncPhotos,
            setValue: setForceSyncPhotos,
            disabled: !hasPhotoField,
            color: undefined as 'accent' | undefined,
        },
        {
            key: 'sendExpiryEmails',
            label: 'Verstuur verloopmails',
            description: 'Stuur notificatiemail naar recent verlopen leden',
            value: hasLifecycleField && sendExpiryEmails,
            setValue: setSendExpiryEmails,
            disabled: !hasLifecycleField,
            color: undefined as 'accent' | undefined,
        },
        {
            key: 'ignoreGracePeriod',
            label: 'Negeer 14-dagen gratieperiode',
            description: 'Verplaats verlopen leden direct uit Leden_Actief',
            value: hasLifecycleField && ignoreGracePeriod,
            setValue: setIgnoreGracePeriod,
            disabled: !hasLifecycleField,
            color: 'accent' as const,
        },
    ];

    return (
        <Card p="lg" shadow="sm">
            <Stack gap="lg">
                <Group gap="md">
                    <ThemeIcon size="lg">
                        {syncMode === 'full' ? <Users size={20} /> : <UserCheck size={20} />}
                    </ThemeIcon>
                    <Title order={3} size="h4">
                        Sync-instellingen
                    </Title>
                </Group>

                <SegmentedControl
                    fullWidth
                    value={syncMode}
                    onChange={(value) => setSyncMode(value as SyncMode)}
                    disabled={controlsDisabled}
                    data={[
                        { label: 'Volledige sync', value: 'full' },
                        { label: 'Specifieke gebruiker', value: 'single' },
                    ]}
                />

                {syncMode === 'single' && (
                    <Box component="form" id="single-user-sync-form" onSubmit={(e) => { void handleUserSync(e); }}>
                        <TextInput
                            label="Entra ID (Object ID)"
                            placeholder="00000000-0000-0000-0000-000000000000"
                            value={entraId}
                            onChange={(e) => setEntraId(e.currentTarget.value)}
                            error={entraIdError}
                            autoComplete="off"
                            disabled={controlsDisabled}
                        />
                    </Box>
                )}

                <Divider />

                <Stack gap="xs">
                    <Group justify="space-between" align="center">
                        <Text size="xs" fw={600} c="dimmed">
                            Velden ({selectedSyncFields.length}/{SYNC_FIELD_OPTIONS.length})
                        </Text>
                        <Button
                            type="button"
                            variant="subtle"
                            size="compact-xs"
                            disabled={controlsDisabled}
                            onClick={allFieldsSelected ? clearAllFields : selectAllFields}
                        >
                            {allFieldsSelected ? 'Alles deselecteren' : 'Alles selecteren'}
                        </Button>
                    </Group>

                    <Chip.Group
                        multiple
                        value={selectedSyncFields}
                        onChange={(values) => setSelectedSyncFields(values as AzureSyncField[])}
                    >
                        <Group gap="xs" wrap="wrap">
                            {SYNC_FIELD_OPTIONS.map((field) => (
                                <Chip
                                    key={field.id}
                                    value={field.id}
                                    size="xs"
                                    disabled={controlsDisabled}
                                >
                                    {field.label}
                                </Chip>
                            ))}
                        </Group>
                    </Chip.Group>

                    {selectedSyncFields.length === 0 && (
                        <Text size="xs" c="error">
                            Selecteer minimaal één veld om te synchroniseren.
                        </Text>
                    )}
                </Stack>

                <Divider />

                <Stack gap="sm">
                    <Text size="xs" fw={600} c="dimmed">
                        Opties
                    </Text>
                    {toggles.map((item) => (
                        <Switch
                            key={item.key}
                            checked={item.value}
                            onChange={(e) => item.setValue(e.currentTarget.checked)}
                            disabled={controlsDisabled || item.disabled}
                            label={item.label}
                            description={item.description}
                            color={item.color}
                            labelPosition="left"
                            styles={{
                                root: { width: '100%' },
                                body: { width: '100%', justifyContent: 'space-between', alignItems: 'flex-start' },
                                label: { fontSize: 'var(--mantine-font-size-xs)', fontWeight: 600 },
                            }}
                        />
                    ))}
                </Stack>

                <Divider />

                <Stack gap="xs">
                    {isRunning ? (
                        <>
                            <Button
                                type="button"
                                fullWidth
                                color="error"
                                onClick={() => { void handleStopSync(); }}
                                disabled={isStopping || Boolean(status.abortRequested)}
                                loading={isStopping}
                                leftSection={<X size={16} />}
                            >
                                {status.abortRequested ? 'Afbreken aangevraagd...' : 'Synchronisatie stoppen'}
                            </Button>
                            {status.abortRequested && (
                                <Button
                                    type="button"
                                    fullWidth
                                    variant="light"
                                    color="error"
                                    size="xs"
                                    onClick={() => { void handleResetSync(); }}
                                    disabled={isResetting}
                                    loading={isResetting}
                                    leftSection={<RefreshCw size={14} />}
                                >
                                    Forceer reset
                                </Button>
                            )}
                        </>
                    ) : syncMode === 'full' ? (
                        <Button
                            type="button"
                            fullWidth
                            onClick={() => { void handleFullSync(); }}
                            disabled={isBusy || selectedSyncFields.length === 0 || Boolean(connectionError)}
                            loading={isStartingSync}
                            leftSection={<RefreshCw size={16} />}
                        >
                            Start volledige synchronisatie
                        </Button>
                    ) : (
                        <Button
                            type="submit"
                            form="single-user-sync-form"
                            fullWidth
                            disabled={isBusy || !isValidEntraId || selectedSyncFields.length === 0 || Boolean(connectionError)}
                            loading={isUserSyncLoading}
                            leftSection={<UserCheck size={16} />}
                        >
                            Synchroniseer gebruiker
                        </Button>
                    )}
                </Stack>
            </Stack>
        </Card>
    );
}
