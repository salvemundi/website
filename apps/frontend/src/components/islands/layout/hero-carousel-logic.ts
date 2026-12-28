export interface HeroBannerSlideInput {
    afbeelding_id?: string | { id: string } | null;
    display_order: number;
}

export interface CarouselTrackItem {
    key: string;
    src: string;
    slideIndex: number;
    isClone: boolean;
}

function extractValidImageId(
    afbeeldingId: HeroBannerSlideInput['afbeelding_id']
): string | null {
    if (!afbeeldingId) return null;

    const rawId = typeof afbeeldingId === 'string' ? afbeeldingId : afbeeldingId.id;
    const trimmed = rawId.trim();
    return trimmed.length > 0 ? trimmed : null;
}

export function resolveHeroSlideUrls(
    banners: readonly HeroBannerSlideInput[],
    fallbackUrl: string,
    resolveImageUrl: (imageId: string) => string
): string[] {
    const validBanners = banners
        .map((banner) => ({
            display_order: banner.display_order,
            imageId: extractValidImageId(banner.afbeelding_id),
        }))
        .filter((banner): banner is { display_order: number; imageId: string } => banner.imageId !== null)
        .sort((a, b) => a.display_order - b.display_order);

    if (validBanners.length === 0) {
        return [fallbackUrl];
    }

    return validBanners.map((banner) => resolveImageUrl(banner.imageId));
}

export function buildCarouselTrack(slideUrls: readonly string[]): CarouselTrackItem[] {
    if (slideUrls.length === 0) {
        return [];
    }

    const firstUrl = slideUrls.at(0);
    if (!firstUrl) {
        return [];
    }

    if (slideUrls.length === 1) {
        return [
            {
                key: 'slide-0',
                src: firstUrl,
                slideIndex: 0,
                isClone: false,
            },
        ];
    }

    const lastUrl = slideUrls.at(-1);
    if (!lastUrl) {
        return [];
    }

    return [
        {
            key: 'clone-head',
            src: lastUrl,
            slideIndex: slideUrls.length - 1,
            isClone: true,
        },
        ...slideUrls.map((src, index) => ({
            key: `slide-${index}`,
            src,
            slideIndex: index,
            isClone: false,
        })),
        {
            key: 'clone-tail',
            src: firstUrl,
            slideIndex: 0,
            isClone: true,
        },
    ];
}

export function getInitialTrackIndex(slideCount: number): number {
    return slideCount > 1 ? 1 : 0;
}

export function normalizeCloneTrackIndex(trackIndex: number, slideCount: number): number | null {
    if (slideCount <= 1) {
        return null;
    }

    if (trackIndex <= 0) {
        return slideCount;
    }

    if (trackIndex >= slideCount + 1) {
        return 1;
    }

    return null;
}

export function isTrackOnClone(trackIndex: number, slideCount: number): boolean {
    return normalizeCloneTrackIndex(trackIndex, slideCount) !== null;
}

export function stepTrackIndex(
    currentTrackIndex: number,
    slideCount: number,
    direction: 1 | -1,
    reducedMotion: boolean
): number {
    if (slideCount <= 1) {
        return 0;
    }

    if (reducedMotion) {
        const normalized = normalizeCloneTrackIndex(currentTrackIndex, slideCount) ?? currentTrackIndex;
        const clampedReal = Math.min(Math.max(normalized, 1), slideCount);
        return ((clampedReal - 1 + direction + slideCount) % slideCount) + 1;
    }

    const nextIndex = currentTrackIndex + direction;
    if (nextIndex < 0) {
        return 0;
    }
    if (nextIndex > slideCount + 1) {
        return slideCount + 1;
    }
    return nextIndex;
}
