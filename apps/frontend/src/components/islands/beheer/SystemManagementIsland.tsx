'use client';

import { useState, useEffect, useCallback } from 'react';
import {
    Activity,
    CheckCircle2,
    AlertCircle,
    Zap,
    RefreshCw,
    ShieldCheck,
    Clock,
    XCircle,
    CalendarClock,
    BellRing,
    Settings2,
    Database,
    RefreshCcw,
    Gamepad2,
    Sparkles,
    Eye,
    EyeOff
} from 'lucide-react';
import {
    Alert,
    Badge,
    Button,
    Card,
    Divider,
    Group,
    Paper,
    SimpleGrid,
    Stack,
    Tabs,
    Text,
    ThemeIcon,
    Title,
} from '@mantine/core';
import { getServicesStatusAction, type ServiceStatus } from '@/server/actions/infrastructure/services-status.actions';
import { toggleAutomationSetting, type AutomationSetting } from '@/server/actions/beheer/services/beheer-automation.actions';
import BeheerVisibilityToggle from '@/components/ui/beheer/BeheerVisibilityToggle';
import { useSeasonalEffects } from '@/components/providers/SeasonalEffectsProvider';
import { useBeheerToast } from '@/hooks/use-beheer-toast';
import { SEASONAL_EFFECTS, type SeasonalEffectId } from '@/shared/lib/seasonal-effects';
import { safeConsoleError } from '@/server/utils/logger';

interface Props {
    initialStatuses?: ServiceStatus[];
    initialAutomationSettings?: AutomationSetting[];
}

const formatDateTime = (date: Date) => {
    return new Intl.DateTimeFormat('nl-NL', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
    }).format(date);
};

export default function SystemManagementIsland({
    initialStatuses = [],
    initialAutomationSettings = []
}: Props) {
    const { showToast } = useBeheerToast();
    const {
        scheduledEffects,
        previewEffectIds,
        isVisitorDisabled,
        isReducedMotion,
        togglePreviewEffectId,
        setVisitorDisabled,
    } = useSeasonalEffects();
    const [statuses, setStatuses] = useState<ServiceStatus[]>(initialStatuses);
    const [automationSettings, setAutomationSettings] = useState<AutomationSetting[]>(initialAutomationSettings);
    const [lastUpdated, setLastUpdated] = useState<Date | null>(initialStatuses.length > 0 ? new Date() : null);
    const [isRefreshing, setIsRefreshing] = useState(false);
    const [togglingId, setTogglingId] = useState<string | null>(null);
    const [activeTab, setActiveTab] = useState<'status' | 'automation' | 'seasonal'>('status');

    const handleTogglePreview = (effectId: SeasonalEffectId, label: string) => {
        const isCurrentlyPreviewed = previewEffectIds.includes(effectId);
        togglePreviewEffectId(effectId);
        showToast(
            isCurrentlyPreviewed
                ? `Preview voor ${label} uitgezet`
                : `Preview voor ${label} aangezet op deze browser`,
            isCurrentlyPreviewed ? 'info' : 'success'
        );
    };

    const fetchStatus = useCallback(async () => {
        setIsRefreshing(true);
        try {
            const data = await getServicesStatusAction();
            setStatuses(data);
            setLastUpdated(new Date());
        } catch (error) {
            safeConsoleError('[SystemManagementIsland.tsx][SystemManagementIsland] ', error);
        } finally {
            setIsRefreshing(false);
        }
    }, []);

    useEffect(() => {
        const interval = setInterval(() => {
            void fetchStatus();
        }, 30000);
        return () => clearInterval(interval);
    }, [fetchStatus]);

    const handleToggleAutomation = async (key: string) => {
        setTogglingId(key);
        try {
            const res = await toggleAutomationSetting(key);
            if (res.success) {
                setAutomationSettings(prev => prev.map(s =>
                    s.id === key ? { ...s, isActive: !s.isActive } : s
                ));
                const setting = automationSettings.find(s => s.id === key);
                showToast(`${setting?.name} is nu ${!setting?.isActive ? 'ingeschakeld' : 'uitgeschakeld'}`, 'success');
            } else {
                showToast(res.error || 'Bijwerken mislukt', 'error');
            }
        } catch (error) {
            safeConsoleError('[SystemManagementIsland.tsx][SystemManagementIsland] ', error);
            showToast('Er is een onverwachte fout opgetreden', 'error');
        } finally {
            setTogglingId(null);
        }
    };

    const getStatusColor = (status: string): 'success' | 'accent' | 'error' => {
        if (status === 'online') return 'success';
        if (status === 'degraded') return 'accent';
        return 'error';
    };

    const getStatusIcon = (status: string) => {
        if (status === 'online') return <CheckCircle2 size={14} />;
        if (status === 'degraded') return <AlertCircle size={14} />;
        return <XCircle size={14} />;
    };

    return (
        <Stack gap="lg" w="100%">
            <Group justify="space-between" align="center" wrap="wrap" gap="md">
                <Tabs
                    value={activeTab}
                    onChange={(val) => {
                        if (val === 'status' || val === 'automation' || val === 'seasonal') {
                            setActiveTab(val);
                        }
                    }}
                >
                    <Tabs.List>
                        <Tabs.Tab value="status" leftSection={<Activity size={14} />}>
                            Status
                        </Tabs.Tab>
                        <Tabs.Tab value="automation" leftSection={<Settings2 size={14} />}>
                            Automatisering
                        </Tabs.Tab>
                        <Tabs.Tab
                            value="seasonal"
                            leftSection={<Sparkles size={14} />}
                            rightSection={previewEffectIds.length > 0 ? <Badge size="xs" color="accent">Preview</Badge> : undefined}
                        >
                            Seizoenseffecten
                        </Tabs.Tab>
                    </Tabs.List>
                </Tabs>

                <Button
                    type="button"
                    onClick={() => { void fetchStatus(); }}
                    loading={isRefreshing}
                    leftSection={<RefreshCw size={16} />}
                >
                    Update Status
                </Button>
            </Group>

            {activeTab === 'status' ? (
                <SimpleGrid cols={{ base: 1, md: 2 }} spacing="lg">
                    {statuses.length === 0 ? (
                        <Paper withBorder p="xl" ta="center" style={{ borderStyle: 'dashed', gridColumn: '1 / -1' }}>
                            <Stack align="center" gap="xs" py="xl">
                                <AlertCircle size={40} opacity={0.25} />
                                <Text size="sm" fw={600} c="dimmed">Geen status data beschikbaar</Text>
                            </Stack>
                        </Paper>
                    ) : (
                        statuses.map((service) => {
                            const statusColor = getStatusColor(service.status);
                            return (
                                <Card key={service.name} withBorder padding="lg">
                                    <Stack gap="md">
                                        <Group justify="space-between" align="flex-start">
                                            <ThemeIcon size="xl" color="accent">
                                                {service.name.toLowerCase().includes('database') ? <Database size={22} /> : <Zap size={22} />}
                                            </ThemeIcon>
                                            <Badge
                                                color={statusColor}
                                                size="lg"
                                                leftSection={getStatusIcon(service.status)}
                                            >
                                                {service.status}
                                            </Badge>
                                        </Group>

                                        <Stack gap="xs">
                                            <Title order={3} size="h4">{service.name}</Title>
                                            <Group gap="md" wrap="wrap">
                                                <Group gap={6}>
                                                    <Text span c="accent" lh={1}><Clock size={14} /></Text>
                                                    <Text size="xs" fw={600} c="dimmed">
                                                        Latency: {service.latency ? `${service.latency}ms` : 'N/A'}
                                                    </Text>
                                                </Group>

                                                {service.status !== 'online' && service.outageStart && (
                                                    <Text size="xs" fw={600} c="error">
                                                        Offline sinds: {formatDateTime(new Date(service.outageStart))}
                                                    </Text>
                                                )}

                                                {service.status === 'online' && service.lastOffline && (
                                                    <Text size="xs" fw={600} c="dimmed">
                                                        Laatst offline: {formatDateTime(new Date(service.lastOffline))}
                                                    </Text>
                                                )}

                                                {service.status === 'online' && !service.lastOffline && (
                                                    <Text size="xs" fw={600} c="success">
                                                        Geen downtime geregistreerd
                                                    </Text>
                                                )}
                                            </Group>
                                        </Stack>

                                        {service.error && (
                                            <Alert
                                                color={service.status === 'online' ? 'brand' : 'error'}
                                                title={service.status === 'online' ? 'Laatste Foutmelding' : 'Foutmelding Detail'}
                                            >
                                                <Text size="xs">{service.error}</Text>
                                            </Alert>
                                        )}
                                    </Stack>
                                </Card>
                            );
                        })
                    )}
                </SimpleGrid>
            ) : activeTab === 'automation' ? (
                <Stack gap="lg">
                    <SimpleGrid cols={{ base: 1, md: 2 }} spacing="lg">
                        {automationSettings.map((setting) => (
                            <Card key={setting.id} withBorder padding="lg">
                                <Stack justify="space-between" h="100%" gap="md">
                                    <Stack gap="sm">
                                        <Group gap="md">
                                            <ThemeIcon
                                                size="xl"
                                                color={setting.isActive ? 'success' : 'error'}
                                            >
                                                {setting.id === 'mail_expiry_check' ? <CalendarClock size={22} /> :
                                                    setting.id === 'auto_sync_nightly' ? <RefreshCcw size={22} /> :
                                                    setting.id === 'mc_whitelist_sync' ? <Gamepad2 size={22} /> :
                                                        <BellRing size={22} />}
                                            </ThemeIcon>
                                            <Title order={3} size="h5">{setting.name}</Title>
                                        </Group>
                                        <Text size="xs" c="dimmed" lh={1.6}>
                                            {setting.description}
                                        </Text>
                                    </Stack>

                                    <Stack gap="sm">
                                        <Divider />
                                        <Group justify="space-between" align="center" wrap="wrap" gap="sm">
                                            <Badge
                                                color={setting.isActive ? 'success' : 'error'}
                                                size="md"
                                            >
                                                {setting.isActive ? 'Actief' : 'Gepauzeerd'}
                                            </Badge>
                                            <BeheerVisibilityToggle
                                                label="System Toggle"
                                                isVisible={setting.isActive}
                                                onToggle={() => {
                                                    void handleToggleAutomation(setting.id);
                                                }}
                                                isPending={togglingId === setting.id}
                                            />
                                        </Group>
                                    </Stack>
                                </Stack>
                            </Card>
                        ))}
                    </SimpleGrid>

                    <Alert
                        color="accent"
                        icon={<ShieldCheck size={24} />}
                        title="Systeem Veiligheids Protocol"
                    >
                        <Text size="xs" lh={1.6}>
                            Deze toggles beheren kritieke achtergrondprocessen. Wijzigingen treden onmiddellijk in werking.
                            De <Text span fw={700}>Nachtelijke Sync</Text> draait dagelijks om 03:00 en zorgt dat alle Azure-rechten in de cockpit up-to-date zijn.
                            Schakel processen alleen uit bij onderhoud of debugging om data-inconsistentie te voorkomen.
                        </Text>
                    </Alert>
                </Stack>
            ) : (
                <Stack gap="lg">
                    <Alert
                        color={previewEffectIds.length > 0 ? 'accent' : 'brand'}
                        icon={<Sparkles size={20} />}
                        title="Lokale ICT-preview"
                    >
                        <Text size="xs" lh={1.6}>
                            De preview wordt alleen in de <Text span fw={700}>localStorage</Text> van deze browser opgeslagen.
                            Hij werkt zowel ingelogd als uitgelogd op de publieke site zonder cookies of impact op de CDN-cache,
                            en blijft actief totdat je hem hier uitzet of sitegegevens wist. Op <Text span fw={700}>/beheer</Text>, <Text span fw={700}>/safe-havens</Text> en in betaalflows blijft het effect automatisch uit via Focusmodus.
                        </Text>
                    </Alert>

                    {isVisitorDisabled && (
                        <Alert color="accent" title="Bezoekers-uitknop staat uit in deze browser">
                            <Group justify="space-between" align="center" gap="md" wrap="wrap">
                                <Text size="xs" lh={1.6}>
                                    Je hebt seizoenseffecten via de publieke header-knop uitgezet in deze browser. Zet die weer aan om de preview te zien.
                                </Text>
                                <Button
                                    type="button"
                                    size="xs"
                                    variant="light"
                                    onClick={() => setVisitorDisabled(false)}
                                >
                                    Effect weer aanzetten
                                </Button>
                            </Group>
                        </Alert>
                    )}

                    {isReducedMotion && (
                        <Alert color="brand" title="Verminderde beweging staat aan">
                            <Text size="xs" lh={1.6}>
                                Je besturingssysteem of browser geeft <Text span fw={700}>prefers-reduced-motion: reduce</Text> door. Seizoenseffecten worden dan bewust niet getoond.
                            </Text>
                        </Alert>
                    )}

                    <SimpleGrid cols={{ base: 1, md: 2 }} spacing="lg">
                        {SEASONAL_EFFECTS.map((effect) => {
                            const isPreviewed = previewEffectIds.includes(effect.id);
                            const isScheduledToday = scheduledEffects.some((item) => item.id === effect.id);
                            return (
                                <Card key={effect.id} withBorder padding="lg">
                                    <Stack justify="space-between" h="100%" gap="md">
                                        <Stack gap="sm">
                                            <Group justify="space-between" align="flex-start" gap="sm">
                                                <Group gap="md" wrap="nowrap">
                                                    <ThemeIcon size="xl" color={isPreviewed || isScheduledToday ? 'accent' : 'brand'}>
                                                        <Sparkles size={22} />
                                                    </ThemeIcon>
                                                    <Stack gap={2}>
                                                        <Title order={3} size="h5">{effect.label}</Title>
                                                        <Text size="xs" c="dimmed">{effect.dateRangeLabel}</Text>
                                                    </Stack>
                                                </Group>
                                                <Badge color={isPreviewed ? 'accent' : isScheduledToday ? 'success' : 'brand'} size="md">
                                                    {isPreviewed ? 'Preview actief' : isScheduledToday ? 'Automatisch actief' : 'Inactief'}
                                                </Badge>
                                            </Group>
                                            <Text size="xs" c="dimmed" lh={1.6}>
                                                {effect.description}
                                            </Text>
                                        </Stack>

                                        <Stack gap="sm">
                                            <Divider />
                                            <Group justify="space-between" align="center" gap="sm" wrap="wrap">
                                                <Text size="xs" c="dimmed">
                                                    {isPreviewed
                                                        ? 'Actief op publieke pagina\'s (ook na uitloggen).'
                                                        : 'Alleen zichtbaar voor deze browser tijdens preview.'}
                                                </Text>
                                                <Button
                                                    type="button"
                                                    size="xs"
                                                    variant={isPreviewed ? 'outline' : 'filled'}
                                                    color={isPreviewed ? 'error' : 'brand'}
                                                    leftSection={isPreviewed ? <EyeOff size={14} /> : <Eye size={14} />}
                                                    onClick={() => handleTogglePreview(effect.id, effect.label)}
                                                >
                                                    {isPreviewed ? 'Preview uitzetten' : 'Preview aanzetten'}
                                                </Button>
                                            </Group>
                                        </Stack>
                                    </Stack>
                                </Card>
                            );
                        })}
                    </SimpleGrid>
                </Stack>
            )}

            {lastUpdated && (
                <Stack align="center" gap={2} mt="md">
                    <Text size="xs" c="dimmed">System Monitoring Active</Text>
                    <Text size="xs" c="dimmed">{`Last Sync: ${formatDateTime(lastUpdated)}`}</Text>
                </Stack>
            )}
        </Stack>
    );
}
