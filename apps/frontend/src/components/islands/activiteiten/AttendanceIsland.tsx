'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import type { Html5Qrcode } from 'html5-qrcode';
import { getActivitySignups } from '@/server/actions/beheer/activiteiten/beheer-activiteiten-core.actions';
import {
    scanActivityTicketAction,
    toggleCheckInAction,
} from '@/server/actions/beheer/activiteiten/beheer-activiteiten-signups.actions';
import { type ScannedSignupInfo } from '@/server/internal/activiteiten/activiteiten-checkin';
import {
    AlertTriangle,
    FlipHorizontal2,
    QrCode,
    RefreshCw,
    Search,
    UserCheck,
    UserX,
} from 'lucide-react';
import {
    ActionIcon,
    Alert,
    Badge,
    Box,
    Button,
    Card,
    Center,
    Group,
    Loader,
    Modal,
    SimpleGrid,
    Stack,
    Table,
    Text,
    TextInput,
} from '@mantine/core';
import { useBeheerToast } from '@/hooks/use-beheer-toast';
import { safeConsoleError } from '@/server/utils/logger';

interface AttendanceSignup {
    id: number;
    participant_name: string;
    participant_email: string;
    checked_in: boolean;
    qr_token?: string;
    checked_in_at?: string | null;
}

interface ScanBannerState {
    tone: 'success' | 'warning' | 'error';
    title: string;
    message: string;
}

interface AttendanceIslandProps {
    eventId: string;
    eventName: string;
    initialSignups?: AttendanceSignup[];
}

const SCAN_DEBOUNCE_MS = 3000;

function formatCameraError(error: unknown): string {
    const name = error instanceof Error ? error.name : String(error);
    if (/NotAllowed|Permission|permission/i.test(name)) return 'Geef je browser toegang tot de camera en probeer opnieuw.';
    if (/NotFound|DevicesNotFound/i.test(name)) return 'Geen camera gevonden op dit apparaat.';
    if (/NotReadable|TrackStart/i.test(name)) return 'De camera is al in gebruik. Sluit andere camera-apps en probeer opnieuw.';
    return 'De camera kon niet starten. Controleer de cameratoestemming of wissel van camera.';
}

export default function AttendanceIsland({ eventId, initialSignups = [] }: AttendanceIslandProps) {
    const { showToast } = useBeheerToast();
    const [signups, setSignups] = useState<AttendanceSignup[]>(initialSignups);
    const [loading, setLoading] = useState(initialSignups.length === 0);
    const [pendingSignupId, setPendingSignupId] = useState<number | null>(null);
    const [search, setSearch] = useState('');
    const [scanning, setScanning] = useState(false);
    const [scannerReady, setScannerReady] = useState(false);
    const [cameraError, setCameraError] = useState('');
    const [facing, setFacing] = useState<'environment' | 'user'>('environment');
    const [scanResult, setScanResult] = useState<ScanBannerState | null>(null);
    const cameraQueueRef = useRef<Promise<void>>(Promise.resolve());

    const fetchData = useCallback(async () => {
        setLoading(true);
        try {
            const data = await getActivitySignups(eventId);
            const mapped = data.map(s => ({
                id: s.id || 0,
                participant_name: s.participant_name || 'Onbekend',
                participant_email: s.participant_email || 'Geen e-mail',
                checked_in: !!s.checked_in,
                qr_token: s.qr_token || undefined,
                checked_in_at: s.checked_in_at || null
            }));
            setSignups(mapped);
        } catch (error) {
            safeConsoleError('[AttendanceIsland.tsx][AttendanceIsland] ', error);
        } finally {
            setLoading(false);
        }
    }, [eventId]);

    useEffect(() => {
        if (initialSignups.length === 0) {
            void fetchData();
        }
    }, [fetchData, initialSignups.length]);

    const upsertScannedSignup = useCallback((scanned: ScannedSignupInfo) => {
        setSignups(prev => {
            const nextItem: AttendanceSignup = {
                id: scanned.id,
                participant_name: scanned.participant_name,
                participant_email: scanned.participant_email,
                checked_in: scanned.checked_in,
                checked_in_at: scanned.checked_in_at,
                qr_token: scanned.qr_token ?? undefined,
            };
            const exists = prev.some(s => s.id === scanned.id);
            return exists
                ? prev.map(s => (s.id === scanned.id ? nextItem : s))
                : [nextItem, ...prev];
        });
    }, []);

    const handleToggleCheckIn = useCallback(async (
        signupId: number,
        currentStatus: boolean
    ): Promise<{ success: boolean; error?: string }> => {
        const nextStatus = !currentStatus;
        setPendingSignupId(signupId);
        try {
            const result = await toggleCheckInAction(signupId, Number(eventId), nextStatus);
            if (result.success) {
                setSignups(prev => prev.map(s =>
                    s.id === signupId
                        ? { ...s, checked_in: result.checkedIn, checked_in_at: result.checkedInAt }
                        : s
                ));
                showToast(nextStatus ? 'Deelnemer ingecheckt' : 'Check-in ongedaan gemaakt', 'success');
                return { success: true };
            }
            const errorMessage = result.error || 'Inchecken mislukt. Probeer het opnieuw.';
            showToast(errorMessage, 'error');
            return { success: false, error: errorMessage };
        } catch (error) {
            safeConsoleError('[AttendanceIsland.tsx][AttendanceIsland] ', error);
            const errorMessage = 'Er ging iets mis bij het bijwerken van de aanwezigheid.';
            showToast(errorMessage, 'error');
            return { success: false, error: errorMessage };
        } finally {
            setPendingSignupId(prev => (prev === signupId ? null : prev));
        }
    }, [eventId, showToast]);

    const handleLiveScan = useCallback(async (rawToken: string) => {
        try {
            const res = await scanActivityTicketAction(Number(eventId), rawToken);
            if (res.success) {
                upsertScannedSignup(res.signup);
                if (res.status === 'already_checked_in') {
                    setScanResult({
                        tone: 'warning',
                        title: 'Al ingecheckt',
                        message: res.message,
                    });
                } else {
                    setScanResult({
                        tone: 'success',
                        title: 'Ingecheckt!',
                        message: res.message,
                    });
                }
                return;
            }

            if (res.signup) {
                upsertScannedSignup(res.signup);
            }
            setScanResult({
                tone: 'error',
                title: res.status === 'unpaid' ? 'Nog niet betaald' : 'Niet toegelaten',
                message: res.error,
            });
        } catch (error) {
            safeConsoleError('[AttendanceIsland.tsx][handleLiveScan] ', error);
            setScanResult({
                tone: 'error',
                title: 'Scanfout',
                message: 'Scannen mislukt. Controleer je verbinding en probeer opnieuw.',
            });
        }
    }, [eventId, upsertScannedSignup]);

    useEffect(() => {
        if (!scanning) return;

        let disposed = false;
        const isDisposed = () => disposed;
        let scanner: Html5Qrcode | undefined;
        let busy = false;
        let lastToken = '';
        let lastSeen = 0;

        const boot = cameraQueueRef.current.then(async () => {
            await new Promise(resolve => setTimeout(resolve, 150));
            if (isDisposed()) return;

            if (!window.isSecureContext || typeof navigator.mediaDevices === 'undefined' || typeof navigator.mediaDevices.getUserMedia !== 'function') {
                throw new Error('HTTPS vereist voor cameratoegang.');
            }

            const { Html5Qrcode: Scanner, Html5QrcodeSupportedFormats } = await import('html5-qrcode');
            if (isDisposed()) return;

            scanner = new Scanner('reader', {
                formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE],
                verbose: false,
            });

            await scanner.start(
                { facingMode: facing },
                {
                    fps: 10,
                    qrbox: { width: 240, height: 240 },
                },
                (decodedText) => {
                    const now = Date.now();
                    if (isDisposed()) return;
                    if (decodedText === lastToken && now - lastSeen < SCAN_DEBOUNCE_MS) {
                        lastSeen = now;
                        return;
                    }
                    if (busy) return;
                    lastToken = decodedText;
                    lastSeen = now;
                    busy = true;
                    void handleLiveScan(decodedText).finally(() => {
                        if (!isDisposed()) {
                            busy = false;
                        }
                    });
                },
                () => { }
            );

            if (!isDisposed()) {
                setScannerReady(true);
            }
        });

        const handledBoot = boot.catch((reason: unknown) => {
            if (isDisposed()) return;
            setCameraError(
                !window.isSecureContext
                    ? 'Open deze pagina via HTTPS om de camera te gebruiken.'
                    : formatCameraError(reason)
            );
            setScannerReady(false);
        });

        cameraQueueRef.current = handledBoot;

        return () => {
            disposed = true;
            cameraQueueRef.current = handledBoot
                .then(async () => {
                    if (!scanner) return;
                    if (scanner.isScanning) {
                        await scanner.stop();
                    }
                    scanner.clear();
                })
                .catch(() => { });
        };
    }, [scanning, facing, handleLiveScan]);

    const openScanner = () => {
        setCameraError('');
        setScannerReady(false);
        setScanResult(null);
        setScanning(true);
    };

    const closeScanner = () => {
        setScanning(false);
        setScannerReady(false);
    };

    const switchCamera = () => {
        setCameraError('');
        setScannerReady(false);
        setFacing(prev => (prev === 'environment' ? 'user' : 'environment'));
    };

    const filteredSignups = signups.filter(s =>
        s.participant_name.toLowerCase().includes(search.toLowerCase()) ||
        s.participant_email.toLowerCase().includes(search.toLowerCase())
    );

    const stats = {
        total: signups.length,
        checkedIn: signups.filter(s => s.checked_in).length
    };

    const bannerColor = scanResult?.tone === 'success'
        ? 'success'
        : scanResult?.tone === 'warning'
            ? 'accent'
            : 'error';

    const bannerIcon = scanResult?.tone === 'success'
        ? <UserCheck size={20} />
        : scanResult?.tone === 'warning'
            ? <AlertTriangle size={20} />
            : <UserX size={20} />;

    return (
        <Stack gap="lg">
            <SimpleGrid cols={{ base: 1, md: 3 }} spacing="md">
                <Card padding="lg" withBorder shadow="xs">
                    <Text size="sm" fw={700} c="dimmed">Totaal inschrijvingen</Text>
                    <Text size="2rem" fw={900} c="brand">{stats.total}</Text>
                </Card>
                <Card padding="lg" withBorder shadow="xs">
                    <Text size="sm" fw={700} c="dimmed">Aanwezig</Text>
                    <Text size="2rem" fw={900} c="success">{stats.checkedIn}</Text>
                </Card>
                <Card padding="lg" withBorder shadow="xs">
                    <Text size="sm" fw={700} c="dimmed">Nog verwacht</Text>
                    <Text size="2rem" fw={900} c="lightPurple">{stats.total - stats.checkedIn}</Text>
                </Card>
            </SimpleGrid>

            <Stack gap="sm">
                <TextInput
                    placeholder="Zoek deelnemers..."
                    leftSection={<Search size={18} />}
                    size="md"
                    value={search}
                    onChange={(e) => setSearch(e.currentTarget.value)}
                />
                <Box>
                    <Button
                        type="button"
                        onClick={openScanner}
                        size="md"
                        w={{ base: '100%', sm: 'auto' }}
                        leftSection={<QrCode size={18} />}
                    >
                        Scan QR
                    </Button>
                </Box>
            </Stack>

            <Modal
                opened={scanning}
                onClose={closeScanner}
                title="QR-codes scannen (continue modus)"
                centered
                size="md"
            >
                <Stack gap="md">
                    {scanResult && (
                        <Alert
                            color={bannerColor}
                            icon={bannerIcon}
                            title={scanResult.title}
                            withCloseButton
                            onClose={() => setScanResult(null)}
                        >
                            <Text size="sm" fw={600}>{scanResult.message}</Text>
                        </Alert>
                    )}

                    {cameraError && (
                        <Alert color="error" title="Camerafout">
                            <Text size="sm">{cameraError}</Text>
                        </Alert>
                    )}

                    <Box
                        id="reader"
                        w="100%"
                        mih={260}
                        style={{ overflow: 'hidden', borderRadius: 'var(--mantine-radius-md)' }}
                    />

                    {!scannerReady && !cameraError && (
                        <Center>
                            <Group gap="xs">
                                <Loader size="sm" />
                                <Text size="sm" c="dimmed">Camera starten...</Text>
                            </Group>
                        </Center>
                    )}

                    <Group gap="sm" wrap="nowrap">
                        <Button type="button" style={{ flex: 1 }} onClick={closeScanner}>
                            Sluiten
                        </Button>
                        <ActionIcon
                            type="button"
                            size="lg"
                            onClick={switchCamera}
                            aria-label="Wissel camera"
                            title="Camera wisselen"
                        >
                            <FlipHorizontal2 size={18} />
                        </ActionIcon>
                    </Group>
                </Stack>
            </Modal>

            {scanResult && !scanning && (
                <Alert
                    color={bannerColor}
                    icon={bannerIcon}
                    title={scanResult.title}
                    withCloseButton
                    onClose={() => setScanResult(null)}
                >
                    <Text fw={700}>{scanResult.message}</Text>
                </Alert>
            )}

            <Card padding={0} withBorder shadow="lg" style={{ overflow: 'hidden' }}>
                <Table.ScrollContainer minWidth={560}>
                    <Table verticalSpacing="md" horizontalSpacing="lg" highlightOnHover>
                        <Table.Thead>
                            <Table.Tr>
                                <Table.Th>
                                    <Text size="sm" fw={900} c="dimmed">Deelnemer</Text>
                                </Table.Th>
                                <Table.Th visibleFrom="md">
                                    <Text size="sm" fw={900} c="dimmed">E-mail</Text>
                                </Table.Th>
                                <Table.Th>
                                    <Text size="sm" fw={900} c="dimmed">Status</Text>
                                </Table.Th>
                                <Table.Th ta="right">
                                    <Text size="sm" fw={900} c="dimmed">Actie</Text>
                                </Table.Th>
                            </Table.Tr>
                        </Table.Thead>
                        <Table.Tbody>
                            {loading ? (
                                <Table.Tr>
                                    <Table.Td colSpan={4}>
                                        <Center py="xl">
                                            <Stack align="center" gap="xs">
                                                <Loader size="md" />
                                                <Text size="sm" c="dimmed">Laden...</Text>
                                            </Stack>
                                        </Center>
                                    </Table.Td>
                                </Table.Tr>
                            ) : filteredSignups.length === 0 ? (
                                <Table.Tr>
                                    <Table.Td colSpan={4}>
                                        <Center py="xl">
                                            <Text size="sm" c="dimmed" fs="italic">
                                                Geen deelnemers gevonden
                                            </Text>
                                        </Center>
                                    </Table.Td>
                                </Table.Tr>
                            ) : filteredSignups.map((s) => (
                                <Table.Tr key={s.id}>
                                    <Table.Td>
                                        <Text size="sm" fw={700} c="brand">{s.participant_name}</Text>
                                        <Text size="xs" c="dimmed" hiddenFrom="md">{s.participant_email}</Text>
                                    </Table.Td>
                                    <Table.Td visibleFrom="md">
                                        <Text size="sm" fw={500} c="dimmed">{s.participant_email}</Text>
                                    </Table.Td>
                                    <Table.Td style={{ whiteSpace: 'nowrap' }}>
                                        {s.checked_in ? (
                                            <Badge
                                                color="success"
                                                leftSection={<UserCheck size={12} />}
                                                style={{ whiteSpace: 'nowrap', flexShrink: 0 }}
                                            >
                                                Aanwezig
                                            </Badge>
                                        ) : (
                                            <Badge style={{ whiteSpace: 'nowrap', flexShrink: 0 }}>
                                                Niet ingecheckt
                                            </Badge>
                                        )}
                                    </Table.Td>
                                    <Table.Td ta="right" style={{ whiteSpace: 'nowrap' }}>
                                        <Button
                                            type="button"
                                            size="xs"
                                            color={s.checked_in ? 'error' : 'success'}
                                            loading={pendingSignupId === s.id}
                                            disabled={pendingSignupId !== null && pendingSignupId !== s.id}
                                            onClick={() => void handleToggleCheckIn(s.id, s.checked_in)}
                                            style={{ whiteSpace: 'nowrap', flexShrink: 0 }}
                                        >
                                            {s.checked_in ? 'Afmelden' : 'Inchecken'}
                                        </Button>
                                    </Table.Td>
                                </Table.Tr>
                            ))}
                        </Table.Tbody>
                    </Table>
                </Table.ScrollContainer>
            </Card>

            <Center>
                <Button
                    type="button"
                    onClick={() => void fetchData()}
                    loading={loading}
                    leftSection={<RefreshCw size={16} />}
                >
                    Lijst vernieuwen
                </Button>
            </Center>
        </Stack>
    );
}
