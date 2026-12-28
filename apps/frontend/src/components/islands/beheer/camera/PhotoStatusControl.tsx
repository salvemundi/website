'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { SegmentedControl } from '@mantine/core';
import { CAMERA_PHOTO_STATUSES, CAMERA_PHOTO_STATUS_LABEL, type CameraPhotoStatus } from '@salvemundi/validations/client';
import { setCameraPhotoStatusAction } from '@/server/actions/beheer/camera/beheer-camera.actions';

type Toast = (message: string, type: 'success' | 'error') => void;

interface PhotoStatusDisplay {
    color: string;
    /** Volledig label, bijv. voor tellers. */
    label: string;
    /** Zin voor een statusblok, bijv. in het archief. */
    title: string;
    /** Kort label zodat de drie knoppen ook op een smal scherm passen. */
    short: string;
}

/** Eén plek voor kleur en teksten van de foto-status (foto-status pagina en archief). */
export const PHOTO_STATUS_DISPLAY = new Map<CameraPhotoStatus, PhotoStatusDisplay>(
    CAMERA_PHOTO_STATUSES.map((s) => {
        const label = CAMERA_PHOTO_STATUS_LABEL[s as keyof typeof CAMERA_PHOTO_STATUS_LABEL];
        if (s === 'not_started') return [s, { color: 'error', label, title: "Foto's nog niet geëdit", short: 'Niet geëdit' }];
        if (s === 'editing') return [s, { color: 'accent', label, title: "Foto's worden geëdit", short: 'Editen' }];
        return [s, { color: 'success', label, title: "Foto's staan online", short: 'Online' }];
    }),
);

export function photoStatusColor(status: CameraPhotoStatus): string {
    return PHOTO_STATUS_DISPLAY.get(status)?.color ?? 'brand';
}

/** Houdt de foto-status bij en slaat een wijziging direct op (met terugzetten bij een fout). */
export function usePhotoStatus(id: string, eventName: string, initial: CameraPhotoStatus, showToast: Toast) {
    const router = useRouter();
    const [isPending, startTransition] = useTransition();
    const [value, setValue] = useState<CameraPhotoStatus>(initial);

    const change = (next: string) => {
        if (next === value) return;
        const previous = value;
        setValue(next as CameraPhotoStatus);
        startTransition(async () => {
            const result = await setCameraPhotoStatusAction({ id, photo_status: next });
            if (result.success) {
                showToast(`Foto-status van ${eventName} bijgewerkt`, 'success');
                router.refresh();
            } else {
                setValue(previous);
                showToast(result.error, 'error');
            }
        });
    };

    return { value, change, isPending };
}

/** De drie statusknoppen (Niet geëdit / Editen / Online). */
export function PhotoStatusSegments({
    value,
    onChange,
    disabled,
    eventName,
    size = 'sm',
}: {
    value: CameraPhotoStatus;
    onChange: (next: string) => void;
    disabled?: boolean;
    eventName: string;
    size?: 'xs' | 'sm';
}) {
    return (
        <SegmentedControl
            fullWidth
            size={size}
            value={value}
            onChange={onChange}
            disabled={disabled}
            color={photoStatusColor(value)}
            aria-label={`Foto-status van ${eventName}`}
            data={CAMERA_PHOTO_STATUSES.map((s) => ({ value: s, label: PHOTO_STATUS_DISPLAY.get(s)?.short ?? s }))}
        />
    );
}
