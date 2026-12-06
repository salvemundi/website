'use client';

import { useState } from 'react';
import { AlertCircle } from 'lucide-react';
import { Container, Paper, Stack, Text, Title } from '@mantine/core';
import { useBeheerToast } from '@/hooks/use-beheer-toast';
import { deleteSticker, updateSticker } from '@/server/actions/beheer/stickers/beheer-stickers.actions';
import StickersTable from '@/components/beheer/stickers/StickersTable';
import { type StickerPublic } from '@salvemundi/validations';
import { safeConsoleError } from '@/server/utils/logger';

type BeheerSticker = Omit<StickerPublic, 'user_updated' | 'date_updated'>;

interface StickerManagementIslandProps {
    initialStickers: BeheerSticker[];
}

export default function StickerManagementIsland({
    initialStickers
}: StickerManagementIslandProps) {
    const { showToast } = useBeheerToast();
    const [stickers, setStickers] = useState(initialStickers);

    const handleDelete = async (id: number) => {
        try {
            const res = await deleteSticker(id);
            if (!res.success) {
                showToast(res.error || 'Fout bij verwijderen', 'error');
                return;
            }
            setStickers(prev => prev.filter(s => s.id !== id));
            showToast('Sticker succesvol verwijderd', 'success');
        } catch (error) {
            safeConsoleError('[StickerManagementIsland.tsx][StickerManagementIsland] ', error);
            showToast('Fout bij verwijderen', 'error');
        }
    };

    const handleApprove = async (id: number) => {
        try {
            const res = await updateSticker(id, { status: 'published' });
            if (!res.success) {
                showToast(res.error || 'Fout bij publiceren', 'error');
                return;
            }
            setStickers(prev => prev.map(s => s.id === id ? { ...s, status: 'published' } : s));
            showToast('Sticker succesvol gepubliceerd', 'success');
        } catch (error) {
            safeConsoleError('[StickerManagementIsland.tsx][StickerManagementIsland] ', error);
            showToast('Fout bij publiceren', 'error');
        }
    };

    return (
        <Container size="xl" py="xl">
            {stickers.length > 0 ? (
                <StickersTable
                    stickers={stickers}
                    onDelete={(id) => {
                        void handleDelete(id);
                    }}
                    onApprove={(id) => {
                        void handleApprove(id);
                    }}
                />
            ) : (
                <Paper withBorder p="xl" ta="center" style={{ borderStyle: 'dashed' }}>
                    <Stack align="center" gap="xs" py="xl">
                        <AlertCircle size={48} opacity={0.25} />
                        <Title order={2} size="h3">Geen stickers gevonden</Title>
                        <Text size="sm" c="dimmed">Er zijn nog geen stickers geregistreerd.</Text>
                    </Stack>
                </Paper>
            )}
        </Container>
    );
}
