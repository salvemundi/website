'use client';

import { useState } from 'react';
import { Download } from 'lucide-react';
import { ActionIcon, Button, type ButtonProps } from '@mantine/core';
import { downloadTicketQrPng, type TicketQrDownloadOptions } from '@/lib/qr/qr-client';
import { useBeheerToast } from '@/hooks/use-beheer-toast';

interface TicketQrDownloadButtonProps extends TicketQrDownloadOptions {
    label?: string;
    size?: ButtonProps['size'];
    fullWidth?: boolean;
    iconOnly?: boolean;
}

export default function TicketQrDownloadButton({
    qrToken,
    title,
    subtitle,
    fileName,
    label = 'Download QR (PNG)',
    size = 'sm',
    fullWidth = false,
    iconOnly = false,
}: TicketQrDownloadButtonProps) {
    const { showToast } = useBeheerToast();
    const [isDownloading, setIsDownloading] = useState(false);

    if (!qrToken) return null;

    const handleDownload = async () => {
        if (isDownloading) return;
        setIsDownloading(true);
        try {
            await downloadTicketQrPng({ qrToken, title, subtitle, fileName });
            showToast('Ticket opgeslagen als PNG', 'success');
        } catch {
            showToast('Er is een fout opgetreden bij het downloaden van je ticket.', 'error');
        } finally {
            setIsDownloading(false);
        }
    };

    if (iconOnly) {
        return (
            <ActionIcon
                type="button"
                size="lg"
                loading={isDownloading}
                onClick={() => { void handleDownload(); }}
                title={label}
                aria-label={label}
            >
                <Download size={18} />
            </ActionIcon>
        );
    }

    return (
        <Button
            type="button"
            variant="light"
            size={size}
            fullWidth={fullWidth}
            loading={isDownloading}
            leftSection={<Download size={16} />}
            onClick={() => { void handleDownload(); }}
        >
            {label}
        </Button>
    );
}
