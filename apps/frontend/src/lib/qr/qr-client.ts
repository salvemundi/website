'use client';

import { BRAND_COLORS } from '@/lib/config/theme';
import { OWL_CROP_RATIO, buildSalveMundiQr, findOpaqueBounds, svgToDataUri, type LogoRgba } from './qr-render';

export const QR_LOGO_SOURCES = {
    kleur: '/img/qr/logo-kleur.png',
    paars: '/img/qr/logo-paars.png',
} as const;

const resolvedLogoCache = new Map<string, LogoRgba>();
const pendingLogoCache = new Map<string, Promise<LogoRgba>>();

export function loadImage(src: string): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error('Afbeelding laden mislukt'));
        img.src = src;
    });
}

export function getCachedLogo(src: string): LogoRgba | null {
    return resolvedLogoCache.get(src) ?? null;
}

async function prepareLogoFromUrl(src: string): Promise<LogoRgba> {
    const img = await loadImage(src);
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = Math.round(img.naturalHeight * OWL_CROP_RATIO);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Canvas niet beschikbaar');
    ctx.drawImage(img, 0, 0, img.naturalWidth, canvas.height, 0, 0, canvas.width, canvas.height);

    const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const bounds = findOpaqueBounds(data, width, height);
    if (!bounds) throw new Error('Logo is leeg');

    const out = document.createElement('canvas');
    out.width = bounds.width;
    out.height = bounds.height;
    const octx = out.getContext('2d', { willReadFrequently: true });
    if (!octx) throw new Error('Canvas niet beschikbaar');
    octx.drawImage(canvas, bounds.x, bounds.y, bounds.width, bounds.height, 0, 0, bounds.width, bounds.height);

    const logo: LogoRgba = { width: bounds.width, height: bounds.height, data: octx.getImageData(0, 0, bounds.width, bounds.height).data };
    resolvedLogoCache.set(src, logo);
    return logo;
}

export function loadPreparedLogo(src: string): Promise<LogoRgba> {
    const resolved = resolvedLogoCache.get(src);
    if (resolved) return Promise.resolve(resolved);
    const existing = pendingLogoCache.get(src);
    if (existing) return existing;

    const promise = prepareLogoFromUrl(src).catch((error: unknown) => {
        pendingLogoCache.delete(src);
        throw error;
    });
    pendingLogoCache.set(src, promise);
    return promise;
}

export async function generateTicketQrSvgDataUri(value: string, size = 400): Promise<string> {
    const logo = await loadPreparedLogo(QR_LOGO_SOURCES.kleur);
    return svgToDataUri(buildSalveMundiQr(value, logo, { size }).svg);
}

export interface TicketQrDownloadOptions {
    qrToken: string;
    title: string;
    subtitle?: string;
    fileName?: string;
}

function sanitizeFileName(name: string): string {
    return name
        .trim()
        .replace(/[^a-zA-Z0-9\s_-]/g, '')
        .replace(/\s+/g, '-')
        .slice(0, 80) || 'Salve-Mundi-Ticket';
}

export async function downloadTicketQrPng({
    qrToken,
    title,
    subtitle,
    fileName,
}: TicketQrDownloadOptions): Promise<void> {
    if (!qrToken) return;

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas niet beschikbaar');

    const width = 600;
    const height = 800;
    canvas.width = width;
    canvas.height = height;

    // Solid white background ensures dark-mode galleries keep a scan-safe quiet zone
    ctx.fillStyle = BRAND_COLORS.lightSurface;
    ctx.fillRect(0, 0, width, height);

    ctx.fillStyle = BRAND_COLORS.purple;
    ctx.fillRect(0, 0, width, 120);

    ctx.fillStyle = BRAND_COLORS.lightSurface;
    ctx.font = 'bold 30px Poppins, Arial, sans-serif';
    ctx.textAlign = 'center';
    const headerText = title.length > 28 ? `${title.slice(0, 27)}…` : title;
    ctx.fillText(headerText.toUpperCase(), width / 2, 74, width - 48);

    if (subtitle) {
        ctx.fillStyle = BRAND_COLORS.darkBase;
        ctx.font = 'bold 32px Poppins, Arial, sans-serif';
        ctx.fillText(subtitle, width / 2, 200, width - 64);

        ctx.strokeStyle = BRAND_COLORS.lightPurple;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(100, 240);
        ctx.lineTo(500, 240);
        ctx.stroke();
    }

    const qrDataUrl = await generateTicketQrSvgDataUri(qrToken, 440);
    const qrImg = await loadImage(qrDataUrl);
    const qrSize = 420;
    const qrTop = subtitle ? 275 : 210;
    ctx.drawImage(qrImg, (width - qrSize) / 2, qrTop, qrSize, qrSize);

    ctx.fillStyle = BRAND_COLORS.darkSurface;
    ctx.font = '20px Poppins, Arial, sans-serif';
    ctx.fillText('Toon deze code bij de ingang', width / 2, 750);

    const link = document.createElement('a');
    link.download = `${sanitizeFileName(fileName ?? `Ticket-${title}`)}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
}
