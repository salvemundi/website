
import { BRAND_CONFIG } from '../config/brand';

export type ImageAssetPreset = 'avatar' | 'mobile' | 'blur';

export interface ImageAssetPresetConfig {
    width: number;
    quality: number;
    format: 'webp';
    withoutEnlargement: true;
}

export const IMAGE_ASSET_PRESETS: ReadonlyMap<ImageAssetPreset, ImageAssetPresetConfig> = new Map([
    ['avatar', { width: 160, quality: 80, format: 'webp', withoutEnlargement: true }],
    ['mobile', { width: 1280, quality: 82, format: 'webp', withoutEnlargement: true }],
    ['blur', { width: 400, quality: 75, format: 'webp', withoutEnlargement: true }],
]);

export function getImageUrl(
    idOrObject?: string | { id: string } | null,
    preset?: ImageAssetPreset
): string {
    const DEFAULT_FALLBACK = BRAND_CONFIG.logoFallbackLight;

    if (!idOrObject) return DEFAULT_FALLBACK;

    const id = typeof idOrObject === 'string' ? idOrObject : idOrObject.id;
    if (!id) return DEFAULT_FALLBACK;

    if (
        id.startsWith('/api/assets/') ||
        id.startsWith('http') ||
        id.startsWith('data:') ||
        id.startsWith('blob:') ||
        (id.startsWith('/') && !id.startsWith('/api/'))
    ) {
        return id;
    }

    if (preset && IMAGE_ASSET_PRESETS.has(preset)) {
        return `/api/assets/${id}?preset=${preset}`;
    }

    return `/api/assets/${id}`;
}

