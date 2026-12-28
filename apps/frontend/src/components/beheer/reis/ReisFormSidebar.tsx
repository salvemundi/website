'use client';

import { Upload, X, Save, Eye, AlertTriangle } from 'lucide-react';
import { useRef } from 'react';
import {
    ActionIcon,
    Alert,
    Badge,
    Box,
    Button,
    Card,
    Checkbox,
    Divider,
    FileButton,
    Group,
    Paper,
    Stack,
    Text,
    ThemeIcon,
    Title,
} from '@mantine/core';
import MediaAsset from '@/components/ui/media/MediaAsset';

interface ReisFormSidebarProps {
    isAdding: boolean;
    pending: boolean;
    imagePreview: string | { id: string; type?: string | null } | null;
    onImageChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
    onRemoveImage: () => void;
    onCancel?: () => void;
    registrationOpen: boolean;
    setRegistrationOpen: (open: boolean) => void;
    allowFinalPayments: boolean;
    setAllowFinalPayments: (allow: boolean) => void;
    allowDepositPayments: boolean;
    setAllowDepositPayments: (allow: boolean) => void;
    allowGroupSelection: boolean;
    setAllowGroupSelection: (allow: boolean) => void;
    showGroupMembers: boolean;
    setShowGroupMembers: (show: boolean) => void;
    isBusTrip: boolean;
    setIsBusTrip: (isBus: boolean) => void;
    registrationStartDate?: string | null;
}

export default function ReisFormSidebar({
    isAdding,
    pending,
    imagePreview,
    onImageChange,
    onRemoveImage,
    onCancel,
    registrationOpen,
    setRegistrationOpen,
    allowFinalPayments,
    setAllowFinalPayments,
    allowDepositPayments,
    setAllowDepositPayments,
    allowGroupSelection,
    setAllowGroupSelection,
    showGroupMembers,
    setShowGroupMembers,
    isBusTrip,
    setIsBusTrip,
    registrationStartDate
}: ReisFormSidebarProps) {
    const fileInputRef = useRef<HTMLInputElement>(null);
    const isAutoOpen = !registrationOpen && registrationStartDate && new Date(registrationStartDate) <= new Date();

    return (
        <Stack gap="lg" pos={{ lg: 'sticky' }} top={{ lg: 32 }}>
            <Card withBorder padding="lg">
                <Group gap="sm" mb="md">
                    <ThemeIcon size="md" color="accent">
                        <Upload size={16} />
                    </ThemeIcon>
                    <Title order={2} size="h5">Banner</Title>
                </Group>
                <Divider mb="md" />
                {!imagePreview ? (
                    <Paper
                        withBorder
                        p="xl"
                        onClick={() => fileInputRef.current?.click()}
                        style={{
                            borderStyle: 'dashed',
                            cursor: 'pointer',
                            minHeight: 160,
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: 'center',
                            justifyContent: 'center',
                        }}
                    >
                        <Upload size={24} />
                        <Text size="xs" fw={600} c="dimmed" mt="xs" ta="center">
                            Upload banner (afbeelding of video)
                        </Text>
                        <FileButton
                            ref={fileInputRef}
                            name="image_file"
                            accept="image/*,video/*"
                            onChange={() => {}}
                            inputProps={{ onChange: onImageChange }}
                        >
                            {() => null}
                        </FileButton>
                    </Paper>
                ) : (
                    <Box
                        pos="relative"
                        h={160}
                        style={{
                            borderRadius: 'var(--mantine-radius-md)',
                            overflow: 'hidden',
                            border: '1px solid var(--mantine-color-default-border)',
                        }}
                    >
                        <MediaAsset
                            asset={imagePreview}
                            alt="Preview"
                            fill
                            objectFit="contain"
                        />
                        <Group gap="xs" pos="absolute" top={8} right={8}>
                            <ActionIcon
                                type="button"
                                size="md"
                                onClick={() => fileInputRef.current?.click()}
                                aria-label="Banner wijzigen"
                            >
                                <Upload size={14} />
                            </ActionIcon>
                            <ActionIcon
                                type="button"
                                color="error"
                                size="md"
                                onClick={onRemoveImage}
                                aria-label="Banner verwijderen"
                            >
                                <X size={14} />
                            </ActionIcon>
                        </Group>
                        <FileButton
                            ref={fileInputRef}
                            name="image_file"
                            accept="image/*,video/*"
                            onChange={() => {}}
                            inputProps={{ onChange: onImageChange }}
                        >
                            {() => null}
                        </FileButton>
                    </Box>
                )}
            </Card>

            <Card withBorder padding="lg">
                <Group gap="sm" mb="md">
                    <ThemeIcon size="md" color="accent">
                        <Eye size={16} />
                    </ThemeIcon>
                    <Title order={2} size="h5">Instellingen</Title>
                </Group>
                <Divider mb="md" />
                <Stack gap="sm">
                    <Paper withBorder p="sm">
                        <Group justify="space-between" wrap="wrap" gap="xs">
                            <Checkbox
                                checked={registrationOpen}
                                onChange={(e) => setRegistrationOpen(e.currentTarget.checked)}
                                label="Inschrijving Open"
                            />
                            {isAutoOpen && (
                                <Badge color="success" size="xs">
                                    Auto-Open Actief
                                </Badge>
                            )}
                        </Group>
                    </Paper>

                    <Paper withBorder p="sm">
                        <Checkbox
                            checked={allowDepositPayments}
                            onChange={(e) => setAllowDepositPayments(e.currentTarget.checked)}
                            label="Aanbetalingen Open"
                        />
                    </Paper>

                    <Paper withBorder p="sm">
                        <Checkbox
                            checked={allowFinalPayments}
                            onChange={(e) => setAllowFinalPayments(e.currentTarget.checked)}
                            label="Restbetalingen Aan"
                        />
                    </Paper>

                    {allowFinalPayments && (
                        <Alert color="accent" icon={<AlertTriangle size={16} />}>
                            <Text size="xs" fw={600}>
                                Let op: Het inschakelen van restbetalingen sluit automatisch nieuwe inschrijvingen voor deze reis.
                            </Text>
                        </Alert>
                    )}

                    <Paper withBorder p="sm">
                        <Checkbox
                            checked={isBusTrip}
                            onChange={(e) => setIsBusTrip(e.currentTarget.checked)}
                            label="Busreis (Rijbewijs)"
                        />
                    </Paper>

                    <Paper withBorder p="sm">
                        <Checkbox
                            checked={allowGroupSelection}
                            onChange={(e) => setAllowGroupSelection(e.currentTarget.checked)}
                            label="Kamer-/buskeuze open voor deelnemers"
                        />
                    </Paper>

                    <Paper withBorder p="sm">
                        <Checkbox
                            checked={showGroupMembers}
                            onChange={(e) => setShowGroupMembers(e.currentTarget.checked)}
                            label="Toon namen van kamer-/busgenoten"
                        />
                    </Paper>
                </Stack>
            </Card>

            <Stack gap="sm">
                <Button
                    type="submit"
                    loading={pending}
                    fullWidth
                    size="md"
                    leftSection={<Save size={16} />}
                >
                    {pending ? 'Bezig...' : isAdding ? 'Reis Aanmaken' : 'Wijzigingen Opslaan'}
                </Button>

                {onCancel && (
                    <Button
                        type="button"
                        variant="outline"
                        onClick={onCancel}
                        fullWidth
                        size="md"
                    >
                        Annuleren
                    </Button>
                )}
            </Stack>
        </Stack>
    );
}
