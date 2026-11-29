'use client';

import Image from 'next/image';
import { useState } from 'react';
import { ArrowDown, ArrowUp, Images, Save, Trash, Upload } from 'lucide-react';
import {
    Box,
    Button,
    Card,
    FileButton,
    Group,
    SimpleGrid,
    Stack,
    Text,
    TextInput,
    Title,
} from '@mantine/core';
import type { IntroGalleryItem } from '@salvemundi/validations/schema/intro.zod';
import { getImageUrl } from '@/lib/utils/image-utils';
import { ActionButton, EmptyState } from './IntroTabComponents';

interface Props {
    items: IntroGalleryItem[];
    onUpload: (file: File, alt: string) => Promise<boolean>;
    onUpdateAlt: (id: number, alt: string) => Promise<boolean>;
    onReorder: (orderedIds: number[]) => Promise<void>;
    onDelete: (id: number) => Promise<void>;
    uploading: boolean;
    reordering: boolean;
    savingId: number | null;
    deletingId: number | null;
}

export default function IntroGalleryTab({
    items,
    onUpload,
    onUpdateAlt,
    onReorder,
    onDelete,
    uploading,
    reordering,
    savingId,
    deletingId,
}: Props) {
    const [newAlt, setNewAlt] = useState('');
    const [uploadError, setUploadError] = useState<string | null>(null);
    const [draftAlts, setDraftAlts] = useState<Record<number, string>>({});

    const handleFileSelect = async (file: File | null) => {
        if (!file) return;
        setUploadError(null);
        const ok = await onUpload(file, newAlt.trim());
        if (ok) {
            setNewAlt('');
        } else {
            setUploadError('Uploaden mislukt. Controleer het bestandstype en de grootte.');
        }
    };

    const handleMove = (index: number, direction: -1 | 1) => {
        const targetIndex = index + direction;
        if (targetIndex < 0 || targetIndex >= items.length) return;
        const reordered = [...items];
        const [moved] = reordered.splice(index, 1);
        reordered.splice(targetIndex, 0, moved);
        void onReorder(reordered.map((item) => item.id));
    };

    const handleSaveAlt = async (item: IntroGalleryItem) => {
        const draftValue = draftAlts[item.id] ?? (item.alt ?? '');
        const ok = await onUpdateAlt(item.id, draftValue.trim());
        if (ok) {
            setDraftAlts((prev) => {
                const next = { ...prev };
                delete next[item.id];
                return next;
            });
        }
    };

    return (
        <Stack gap="lg">
            <Card withBorder padding="lg">
                <Stack gap="md">
                    <Title order={3} size="xs" c="dimmed" tt="uppercase">
                        Nieuwe sfeerfoto toevoegen (getoond op /intro)
                    </Title>
                    <Group align="flex-end" gap="md" wrap="wrap">
                        <TextInput
                            label="Omschrijving / alt-tekst (optioneel)"
                            placeholder="Bijv. Cantus tijdens de introweek"
                            value={newAlt}
                            onChange={(e) => setNewAlt(e.currentTarget.value)}
                            maxLength={255}
                            style={{ flex: 1, minWidth: 240 }}
                        />
                        <FileButton
                            onChange={(file) => { void handleFileSelect(file); }}
                            accept="image/*"
                        >
                            {(props) => (
                                <Button
                                    {...props}
                                    type="button"
                                    loading={uploading}
                                    leftSection={<Upload size={16} />}
                                >
                                    Foto uploaden
                                </Button>
                            )}
                        </FileButton>
                    </Group>
                    {uploadError && (
                        <Text size="xs" fw={600} c="error">
                            {uploadError}
                        </Text>
                    )}
                </Stack>
            </Card>

            {items.length === 0 ? (
                <EmptyState icon={Images} text="Nog geen sfeerfoto's toegevoegd" />
            ) : (
                <SimpleGrid cols={{ base: 1, sm: 2, lg: 3 }} spacing="md">
                    {items.map((item, index) => {
                        const currentAlt = draftAlts[item.id] ?? (item.alt ?? '');
                        const isDirty = currentAlt.trim() !== (item.alt ?? '').trim();

                        return (
                            <Card key={item.id} withBorder padding="md">
                                <Stack gap="sm" h="100%" justify="space-between">
                                    <Box
                                        pos="relative"
                                        w="100%"
                                        bg="var(--surface-subtle)"
                                        style={{
                                            aspectRatio: '3 / 2',
                                            overflow: 'hidden',
                                            borderRadius: 'var(--mantine-radius-sm)',
                                        }}
                                    >
                                        <Image
                                            src={getImageUrl(item.image)}
                                            alt={item.alt || `Introductie sfeerfoto ${index + 1}`}
                                            fill
                                            sizes="(max-width: 768px) 100vw, (max-width: 1200px) 50vw, 33vw"
                                            style={{ objectFit: 'cover' }}
                                        />
                                    </Box>

                                    <Group align="flex-end" gap="xs" wrap="nowrap">
                                        <TextInput
                                            label="Alt-tekst"
                                            placeholder="Optionele omschrijving..."
                                            value={currentAlt}
                                            maxLength={255}
                                            onChange={(e) => {
                                                const value = e.currentTarget.value;
                                                setDraftAlts((prev) => ({ ...prev, [item.id]: value }));
                                            }}
                                            style={{ flex: 1 }}
                                        />
                                        {isDirty && (
                                            <ActionButton
                                                icon={Save}
                                                onClick={() => { void handleSaveAlt(item); }}
                                                loading={savingId === item.id}
                                                title="Omschrijving opslaan"
                                            />
                                        )}
                                    </Group>

                                    <Group justify="space-between" align="center">
                                        <Group gap="xs">
                                            <ActionButton
                                                icon={ArrowUp}
                                                variant="muted"
                                                disabled={index === 0 || reordering}
                                                onClick={() => handleMove(index, -1)}
                                                title="Eerder tonen"
                                            />
                                            <ActionButton
                                                icon={ArrowDown}
                                                variant="muted"
                                                disabled={index === items.length - 1 || reordering}
                                                onClick={() => handleMove(index, 1)}
                                                title="Later tonen"
                                            />
                                        </Group>
                                        <ActionButton
                                            icon={Trash}
                                            variant="danger"
                                            loading={deletingId === item.id}
                                            onClick={() => { void onDelete(item.id); }}
                                            title="Verwijderen"
                                        />
                                    </Group>
                                </Stack>
                            </Card>
                        );
                    })}
                </SimpleGrid>
            )}
        </Stack>
    );
}
