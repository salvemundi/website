'use client';

import { useState } from 'react';
import Image from 'next/image';
import { Box, Modal, SimpleGrid, UnstyledButton } from '@mantine/core';
import type { IntroGalleryItem } from '@salvemundi/validations/schema/intro.zod';
import { getImageUrl } from '@/lib/utils/image-utils';
import { FallbackLogo } from '@/components/ui/media/FallbackLogo';

interface IntroLightboxIslandProps {
    images: IntroGalleryItem[];
}

export const IntroLightboxIsland = ({ images }: IntroLightboxIslandProps) => {
    const [failedImages, setFailedImages] = useState<Set<string>>(new Set());
    const [lightboxOpen, setLightboxOpen] = useState(false);
    const [lightboxImage, setLightboxImage] = useState<{ src: string; alt: string } | null>(null);

    if (images.length === 0) {
        return null;
    }

    const closeLightbox = () => {
        setLightboxOpen(false);
        setLightboxImage(null);
    };

    const openLightbox = (src: string, alt: string) => {
        setLightboxImage({ src, alt });
        setLightboxOpen(true);
    };

    return (
        <>
            <SimpleGrid cols={{ base: 2, sm: 3 }} spacing="sm" mt="lg">
                {images.map((item) => {
                    const src = getImageUrl(item.image);
                    const alt = item.alt || 'Introductie Sfeer';
                    const isFailed = failedImages.has(src);

                    return (
                        <UnstyledButton
                            key={item.id}
                            type="button"
                            onClick={() => openLightbox(src, alt)}
                            style={{ width: '100%' }}
                        >
                            <Box
                                pos="relative"
                                h={128}
                                w="100%"
                                style={{
                                    borderRadius: 'var(--mantine-radius-md)',
                                    overflow: 'hidden',
                                    border: '1px solid var(--surface-subtle-border)',
                                    backgroundColor: 'var(--surface-subtle)',
                                }}
                            >
                                {isFailed ? (
                                    <Box pos="relative" w="100%" h="100%" p="lg">
                                        <FallbackLogo className="object-contain" />
                                    </Box>
                                ) : (
                                    <Image
                                        src={src}
                                        alt={alt}
                                        fill
                                        sizes="(max-width: 640px) 50vw, 33vw"
                                        style={{ objectFit: 'cover' }}
                                        onError={() => setFailedImages(prev => new Set([...prev, src]))}
                                    />
                                )}
                            </Box>
                        </UnstyledButton>
                    );
                })}
            </SimpleGrid>

            <Modal
                opened={lightboxOpen && Boolean(lightboxImage)}
                onClose={closeLightbox}
                size="xl"
                centered
                padding="xs"
                aria-label="Foto voorbeeld"
            >
                {lightboxImage && (
                    <Box pos="relative" h="75vh" w="100%" style={{ borderRadius: 'var(--mantine-radius-md)', overflow: 'hidden' }}>
                        {failedImages.has(lightboxImage.src) ? (
                            <Box pos="relative" w="100%" h="100%" p={48}>
                                <FallbackLogo className="object-contain" />
                            </Box>
                        ) : (
                            <Image
                                src={lightboxImage.src}
                                alt={lightboxImage.alt}
                                fill
                                sizes="90vw"
                                style={{ objectFit: 'contain' }}
                            />
                        )}
                    </Box>
                )}
            </Modal>
        </>
    );
};
