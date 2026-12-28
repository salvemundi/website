'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Image from 'next/image';
import { Box, Flex } from '@mantine/core';
import { useReducedMotion } from '@mantine/hooks';
import {
    buildCarouselTrack,
    getInitialTrackIndex,
    isTrackOnClone,
    normalizeCloneTrackIndex,
    stepTrackIndex,
} from './hero-carousel-logic';

interface HeroCarouselProps {
    slideUrls: string[];
}

const AUTOPLAY_INTERVAL_MS = 5000;
const TRANSITION_DURATION_MS = 500;
const WRAP_FALLBACK_BUFFER_MS = 80;
const MIN_SWIPE_DISTANCE_PX = 50;

export function HeroCarousel({ slideUrls }: HeroCarouselProps) {
    const slideCount = slideUrls.length;
    const isInteractive = slideCount > 1;
    const prefersReducedMotion = useReducedMotion(false);

    const trackItems = useMemo(() => buildCarouselTrack(slideUrls), [slideUrls]);
    const [trackIndex, setTrackIndex] = useState<number>(() => getInitialTrackIndex(slideCount));
    const [isTransitionEnabled, setIsTransitionEnabled] = useState<boolean>(true);
    const [isHovered, setIsHovered] = useState<boolean>(false);
    const [isTouching, setIsTouching] = useState<boolean>(false);
    const [isDocumentHidden, setIsDocumentHidden] = useState<boolean>(false);

    const trackRef = useRef<HTMLDivElement | null>(null);
    const trackIndexRef = useRef<number>(trackIndex);
    const prevSlideCountRef = useRef<number>(slideCount);
    const touchStartXRef = useRef<number | null>(null);
    const touchEndXRef = useRef<number | null>(null);
    const wrapFallbackTimerRef = useRef<number | null>(null);

    useEffect(() => {
        trackIndexRef.current = trackIndex;
    }, [trackIndex]);

    const clearWrapFallbackTimer = useCallback(() => {
        if (wrapFallbackTimerRef.current !== null) {
            window.clearTimeout(wrapFallbackTimerRef.current);
            wrapFallbackTimerRef.current = null;
        }
    }, []);

    const snapFromCloneIfNeeded = useCallback((currentIndex: number) => {
        const normalized = normalizeCloneTrackIndex(currentIndex, slideCount);
        if (normalized === null) return;

        clearWrapFallbackTimer();
        setIsTransitionEnabled(false);
        setTrackIndex(normalized);
    }, [clearWrapFallbackTimer, slideCount]);

    const advance = useCallback((direction: 1 | -1) => {
        if (!isInteractive) return;

        if (!prefersReducedMotion && !isTransitionEnabled) {
            void trackRef.current?.offsetWidth;
            setIsTransitionEnabled(true);
        }
        setTrackIndex((prev) => stepTrackIndex(prev, slideCount, direction, prefersReducedMotion));
    }, [isInteractive, isTransitionEnabled, prefersReducedMotion, slideCount]);

    useEffect(() => {
        if (prevSlideCountRef.current === slideCount) return;
        prevSlideCountRef.current = slideCount;
        clearWrapFallbackTimer();
        setIsTransitionEnabled(false);
        setTrackIndex(getInitialTrackIndex(slideCount));
    }, [clearWrapFallbackTimer, slideCount]);

    useEffect(() => {
        if (!isInteractive || prefersReducedMotion || isTransitionEnabled) return;

        let frameTwo = 0;
        const frameOne = window.requestAnimationFrame(() => {
            frameTwo = window.requestAnimationFrame(() => {
                setIsTransitionEnabled(true);
            });
        });

        return () => {
            window.cancelAnimationFrame(frameOne);
            if (frameTwo !== 0) {
                window.cancelAnimationFrame(frameTwo);
            }
        };
    }, [isInteractive, isTransitionEnabled, prefersReducedMotion]);

    useEffect(() => {
        if (!isInteractive || prefersReducedMotion || !isTrackOnClone(trackIndex, slideCount)) {
            clearWrapFallbackTimer();
            return;
        }

        wrapFallbackTimerRef.current = window.setTimeout(() => {
            snapFromCloneIfNeeded(trackIndex);
        }, TRANSITION_DURATION_MS + WRAP_FALLBACK_BUFFER_MS);

        return clearWrapFallbackTimer;
    }, [clearWrapFallbackTimer, isInteractive, prefersReducedMotion, slideCount, snapFromCloneIfNeeded, trackIndex]);

    useEffect(() => {
        if (!isInteractive) return;

        const handleVisibilityChange = () => {
            const hidden = document.hidden;
            setIsDocumentHidden(hidden);
            if (!hidden) {
                snapFromCloneIfNeeded(trackIndexRef.current);
            }
        };

        setIsDocumentHidden(document.hidden);
        document.addEventListener('visibilitychange', handleVisibilityChange);
        return () => {
            document.removeEventListener('visibilitychange', handleVisibilityChange);
        };
    }, [isInteractive, snapFromCloneIfNeeded]);

    useEffect(() => {
        if (!isInteractive || prefersReducedMotion || isHovered || isTouching || isDocumentHidden) {
            return;
        }

        const interval = window.setInterval(() => {
            advance(1);
        }, AUTOPLAY_INTERVAL_MS);

        return () => window.clearInterval(interval);
    }, [advance, isDocumentHidden, isHovered, isInteractive, isTouching, prefersReducedMotion, trackIndex]);

    if (trackItems.length === 0) return null;

    const handleTransitionEnd = (event: React.TransitionEvent<HTMLDivElement>) => {
        if (event.target !== event.currentTarget || event.propertyName !== 'transform') {
            return;
        }
        snapFromCloneIfNeeded(trackIndex);
    };

    const handleTouchStart = (event: React.TouchEvent) => {
        if (!isInteractive || event.targetTouches.length === 0) return;
        setIsTouching(true);
        touchStartXRef.current = event.targetTouches.item(0).clientX;
        touchEndXRef.current = null;
    };

    const handleTouchMove = (event: React.TouchEvent) => {
        if (!isInteractive || event.targetTouches.length === 0) return;
        touchEndXRef.current = event.targetTouches.item(0).clientX;
    };

    const handleTouchEnd = () => {
        setIsTouching(false);
        if (!isInteractive || touchStartXRef.current === null || touchEndXRef.current === null) {
            touchStartXRef.current = null;
            touchEndXRef.current = null;
            return;
        }

        const diffX = touchStartXRef.current - touchEndXRef.current;
        if (Math.abs(diffX) > MIN_SWIPE_DISTANCE_PX) {
            advance(diffX > 0 ? 1 : -1);
        }

        touchStartXRef.current = null;
        touchEndXRef.current = null;
    };

    const activeTransition =
        isInteractive && isTransitionEnabled && !prefersReducedMotion
            ? `transform ${TRANSITION_DURATION_MS}ms ease-in-out`
            : 'none';

    return (
        <Box
            pos="relative"
            w="100%"
            h="100%"
            bg="var(--mantine-color-default)"
            style={{ overflow: 'hidden' }}
            onMouseEnter={isInteractive ? () => setIsHovered(true) : undefined}
            onMouseLeave={isInteractive ? () => setIsHovered(false) : undefined}
            onTouchStart={isInteractive ? handleTouchStart : undefined}
            onTouchMove={isInteractive ? handleTouchMove : undefined}
            onTouchEnd={isInteractive ? handleTouchEnd : undefined}
            onTouchCancel={isInteractive ? handleTouchEnd : undefined}
        >
            <Flex
                ref={trackRef}
                w="100%"
                h="100%"
                onTransitionEnd={isInteractive ? handleTransitionEnd : undefined}
                style={{
                    transition: activeTransition,
                    transform: `translate3d(-${trackIndex * 100}%, 0, 0)`,
                }}
            >
                {trackItems.map((item) => {
                    const isPrimaryLcpSlide = !item.isClone && item.slideIndex === 0;
                    const shouldLoadEager = item.isClone || item.slideIndex === slideCount - 1;

                    return (
                        <Box
                            key={item.key}
                            pos="relative"
                            w="100%"
                            h="100%"
                            aria-hidden={item.isClone || undefined}
                            style={{ flexShrink: 0 }}
                        >
                            <Image
                                src={item.src}
                                alt={item.isClone ? '' : `Sfeerimpressie ${item.slideIndex + 1}`}
                                fill
                                priority={isPrimaryLcpSlide}
                                fetchPriority={isPrimaryLcpSlide ? 'high' : undefined}
                                loading={isPrimaryLcpSlide ? undefined : shouldLoadEager ? 'eager' : undefined}
                                sizes="(max-width: 768px) 100vw, (max-width: 1280px) 50vw, 600px"
                                className="object-cover"
                            />
                        </Box>
                    );
                })}
            </Flex>
        </Box>
    );
}
