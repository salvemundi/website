'use client';

import { Button, Group } from '@mantine/core';
import { Camera, Images } from 'lucide-react';
import Link from '@/components/ui/Link';
import CalendarExportButton from '@/components/islands/activiteiten/CalendarExportButton';

interface Props {
    active: 'planning' | 'fotos';
    /** Alleen gevuld voor leden van het Camera-team: persoonlijke agenda-link. */
    calendarToken: string | null;
}

export default function FotografenHeaderActions({ active, calendarToken }: Props) {
    return (
        <Group gap="xs" wrap="wrap">
            <Button
                component={Link}
                href="/beheer/camera"
                size="sm"
                variant={active === 'planning' ? 'filled' : 'default'}
                leftSection={<Camera size={14} />}
            >
                Planning &amp; uitleen
            </Button>
            <Button
                component={Link}
                href="/beheer/camera/fotos"
                size="sm"
                variant={active === 'fotos' ? 'filled' : 'default'}
                leftSection={<Images size={14} />}
            >
                Foto-status
            </Button>
            {calendarToken && (
                <CalendarExportButton
                    feedPath="/api/camera/ics"
                    calendarToken={calendarToken}
                    calendarName="Salve Mundi Fotograferen"
                    label="Mijn fotografeer-agenda"
                    description="Alle activiteiten waarbij jij als fotograaf bent ingepland komen automatisch in je eigen agenda. Wijzigingen in de planning worden vanzelf bijgewerkt."
                    isLoggedIn
                />
            )}
        </Group>
    );
}
