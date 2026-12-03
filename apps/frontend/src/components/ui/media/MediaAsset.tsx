'use client';

import type { CSSProperties } from 'react';
import Image from 'next/image';
import { getImageUrl } from '@/lib/utils/image-utils';

interface MediaAssetProps {
    asset?: string | { id: string; type?: string | null } | null;
    alt?: string | null;
    className?: string;
    style?: CSSProperties;
    fill?: boolean;
    width?: number;
    height?: number;
    sizes?: string;
    priority?: boolean;
    loading?: 'lazy' | 'eager';
    unoptimized?: boolean;
    objectFit?: 'cover' | 'contain' | 'none' | 'scale-down' | 'fill';
}

export default function MediaAsset({
    asset,
    alt,
    className = '',
    style,
    fill = false,
    width,
    height,
    sizes,
    priority = false,
    loading,
    unoptimized,
    objectFit = 'cover' }: MediaAssetProps) {

    if (!asset) return null;

    const id = typeof asset === 'string' ? asset : asset.id;
    const type = typeof asset === 'object' ? asset.type : null;

    const url = getImageUrl(id);
    if (!url) return null;

    const isLocalPreview = typeof id === 'string' && (id.startsWith('data:') || id.startsWith('blob:'));
    const isVideo = type?.startsWith('video/') ||
        (typeof id === 'string' && (id.includes('video') || id.match(/\.(mp4|webm|ogg|mov)$/i)));

    const shouldOptimize = !unoptimized && !isLocalPreview;
    const finalAlt = alt || 'Media asset';
    const mergedStyle: CSSProperties | undefined = fill || style ? { ...(fill ? { objectFit } : undefined), ...style } : undefined;

    if (isVideo) {
        return (
            <video
                src={url}
                className={`${className} ${fill ? 'absolute inset-0 size-full' : ''}`}
                autoPlay
                loop
                muted
                playsInline
                aria-label={finalAlt}
                style={mergedStyle}
            />
        );
    }

    return (
        <Image
            src={url}
            alt={finalAlt}
            className={className}
            fill={fill}
            width={!fill ? (width || 400) : undefined}
            height={!fill ? (height || 300) : undefined}
            sizes={sizes ?? (fill ? '100vw' : undefined)}
            priority={priority}
            loading={priority ? undefined : (loading ?? 'lazy')}
            unoptimized={!shouldOptimize}
            style={mergedStyle}
        />
    );
}