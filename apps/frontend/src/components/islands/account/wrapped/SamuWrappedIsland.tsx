'use client';

import './samu-wrapped.css';
import { Box, Image, Text, UnstyledButton, VisuallyHidden } from '@mantine/core';
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import { useRouter } from 'next/navigation';
import Link from '@/components/ui/Link';
import { ROUTES } from '@/lib/config/routes';
import { toBlob } from 'html-to-image';
import { X, Share2, Download, RotateCcw, Pause, ChevronLeft, Volume2, VolumeX } from 'lucide-react';
import { type SamuWrappedStats } from '@/lib/wrapped/samu-wrapped.types';
import { BEELDMERK, buildWrappedSlides, prefersReducedMotion, WrappedShareCard } from './wrapped-slides';
import { playWrappedSfx, useWrappedAudio, wrappedSound } from './wrapped-audio';

const SLIDE_DURATION_MS = 7000;
const HOLD_THRESHOLD_MS = 220;
const SWIPE_THRESHOLD_PX = 50;
const INTRO_MS = 1950;
const INTRO_OFFSET_MS = 1650;
const WIPE_MS = 760;
const ENTER_OFFSET_MS = 260;

const FOCUSABLE_SELECTOR = 'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

type Direction = 'next' | 'prev';

interface Transition {
    id: number;
    prevId: number;
    from: number;
    dir: Direction;
}

interface Props {
    stats: SamuWrappedStats;
}

function isInteractiveTarget(target: EventTarget | null): boolean {
    return target instanceof Element && target.closest('button, a, input, select, textarea, [role="button"]') !== null;
}

export default function SamuWrappedIsland({ stats }: Props) {
    const router = useRouter();
    const slides = useMemo(() => {
        const built = buildWrappedSlides(stats);
        built.push({ id: 'summary', section: 'Delen', theme: 'dark', content: null });
        return built;
    }, [stats]);

    const [index, setIndex] = useState(0);
    const [navId, setNavId] = useState(0);
    const [transition, setTransition] = useState<Transition | null>(null);
    const [intro, setIntro] = useState(() => !prefersReducedMotion());
    const [paused, setPaused] = useState(false);
    const [sharing, setSharing] = useState(false);
    const [shareError, setShareError] = useState<string | null>(null);
    const { muted, toggleMuted } = useWrappedAudio();

    const dialogRef = useRef<HTMLDivElement>(null);
    const cardRef = useRef<HTMLDivElement>(null);
    const pointerRef = useRef<{ x: number; y: number; t: number } | null>(null);
    const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const heldRef = useRef(false);
    const indexRef = useRef(0);
    const navRef = useRef(0);
    const sharingRef = useRef(false);
    const renderPromiseRef = useRef<Promise<Blob | null> | null>(null);

    const lastIndex = slides.length - 1;
    const isLast = index === lastIndex;
    const current = slides.at(index) ?? slides[0];

    const go = useCallback((target: number) => {
        const from = indexRef.current;
        const to = Math.max(0, Math.min(target, lastIndex));
        if (to === from) return;
        const prevId = navRef.current;
        const id = prevId + 1;
        indexRef.current = to;
        navRef.current = id;
        setIndex(to);
        setNavId(id);
        setTransition(prefersReducedMotion() ? null : { id, prevId, from, dir: to > from ? 'next' : 'prev' });
        playWrappedSfx(to > from ? 'whoosh' : 'whoosh-back');
        playWrappedSfx(to === lastIndex ? 'finale' : 'pop', ENTER_OFFSET_MS + 120);
    }, [lastIndex]);

    const next = useCallback(() => go(indexRef.current + 1), [go]);
    const prev = useCallback(() => go(indexRef.current - 1), [go]);

    useEffect(() => {
        if (!transition) return;
        const timer = setTimeout(() => setTransition(null), WIPE_MS);
        return () => clearTimeout(timer);
    }, [transition]);

    useEffect(() => {
        if (prefersReducedMotion()) {
            setIntro(false);
            return;
        }
        const timer = setTimeout(() => setIntro(false), INTRO_MS);
        void wrappedSound.unlock().then((ok) => { if (ok) playWrappedSfx('intro'); });
        return () => clearTimeout(timer);
    }, []);

    useEffect(() => {
        const original = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        dialogRef.current?.focus();
        return () => {
            document.body.style.overflow = original;
            if (holdTimer.current) {
                clearTimeout(holdTimer.current);
                holdTimer.current = null;
            }
        };
    }, []);

    // Toetsenbord + Escape-sluiting + WCAG focus trap
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                e.preventDefault();
                router.push(ROUTES.ACCOUNT);
                return;
            }

            if (e.key === 'Tab') {
                const container = dialogRef.current;
                if (!container) return;
                const focusables = [...container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)];
                if (focusables.length === 0) return;
                const first = focusables[0];
                const last = focusables[focusables.length - 1];
                if (e.shiftKey) {
                    if (document.activeElement === first || !container.contains(document.activeElement)) {
                        e.preventDefault();
                        last.focus();
                    }
                } else if (document.activeElement === last || !container.contains(document.activeElement)) {
                    e.preventDefault();
                    first.focus();
                }
                return;
            }

            if (e.ctrlKey || e.metaKey || e.altKey) return;

            if (e.key === 'ArrowRight') {
                e.preventDefault();
                if (intro) {
                    setIntro(false);
                    return;
                }
                next();
            } else if (e.key === 'ArrowLeft') {
                if (!intro) {
                    e.preventDefault();
                    prev();
                }
            } else if (e.key === ' ') {
                if (isInteractiveTarget(e.target)) return;
                e.preventDefault();
                if (intro) {
                    setIntro(false);
                    return;
                }
                next();
            } else if (e.key.toLowerCase() === 'p') {
                if (isInteractiveTarget(e.target)) return;
                setPaused((p) => !p);
            } else if (e.key.toLowerCase() === 'm') {
                if (isInteractiveTarget(e.target)) return;
                toggleMuted();
            }
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [intro, next, prev, router, toggleMuted]);

    useEffect(() => {
        const onVisibility = () => setPaused(document.hidden);
        document.addEventListener('visibilitychange', onVisibility);
        return () => document.removeEventListener('visibilitychange', onVisibility);
    }, []);

    const isControl = (e: ReactPointerEvent<HTMLDivElement>) =>
        e.target instanceof Element && e.target.closest('button:not(:disabled), a') !== null;

    const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
        if (isControl(e)) return;
        pointerRef.current = { x: e.clientX, y: e.clientY, t: Date.now() };
        heldRef.current = false;
        if (holdTimer.current) clearTimeout(holdTimer.current);
        holdTimer.current = setTimeout(() => {
            heldRef.current = true;
            setPaused(true);
        }, HOLD_THRESHOLD_MS);
    };

    const endPointer = (e: ReactPointerEvent<HTMLDivElement>, cancelled = false) => {
        if (holdTimer.current) {
            clearTimeout(holdTimer.current);
            holdTimer.current = null;
        }
        const start = pointerRef.current;
        pointerRef.current = null;

        if (heldRef.current) {
            heldRef.current = false;
            setPaused(false);
            return;
        }
        if (!start || cancelled || isControl(e)) return;

        const dx = e.clientX - start.x;
        const dy = e.clientY - start.y;
        if (Math.abs(dx) > SWIPE_THRESHOLD_PX && Math.abs(dx) > Math.abs(dy)) {
            if (dx < 0) next(); else prev();
            return;
        }
        if (Math.abs(dx) < 10 && Math.abs(dy) < 10) {
            const rect = e.currentTarget.getBoundingClientRect();
            if (e.clientX - rect.left < rect.width * 0.3) prev(); else next();
        }
    };

    const fileName = `samu-wrapped-${stats.year}.png`;
    const [imageBlob, setImageBlob] = useState<Blob | null>(null);

    // Invalideer gecachete PNG bij resize of nieuwe stats
    useEffect(() => {
        setImageBlob(null);
    }, [stats]);

    useEffect(() => {
        const onResize = () => setImageBlob(null);
        window.addEventListener('resize', onResize);
        return () => window.removeEventListener('resize', onResize);
    }, []);

    /**
     * Singleflight PNG-render: wacht op fonts, forceert vaste export-layout (alle rijen zichtbaar)
     * en voorkomt dubbele/parallelle toBlob-aanroepen.
     */
    const renderImage = useCallback(async (): Promise<Blob | null> => {
        if (renderPromiseRef.current) return renderPromiseRef.current;
        const wrapper = cardRef.current;
        if (!wrapper) return null;

        const task = (async (): Promise<Blob | null> => {
            if (typeof document !== 'undefined' && 'fonts' in document) {
                await document.fonts.ready;
            }
            wrapper.dataset.wrappedExporting = 'true';
            try {
                return await toBlob(wrapper, { pixelRatio: 3 });
            } finally {
                delete wrapper.dataset.wrappedExporting;
            }
        })().finally(() => {
            renderPromiseRef.current = null;
        });

        renderPromiseRef.current = task;
        return task;
    }, []);

    // Vooraf renderen zodra de laatste slide zichtbaar is (zodat iOS navigator.share direct binnen de klik blijft)
    useEffect(() => {
        if (!isLast) return;
        let cancelled = false;
        const timer = setTimeout(() => {
            renderImage()
                .then((blob) => { if (!cancelled && blob) setImageBlob(blob); })
                .catch(() => undefined);
        }, 1200);
        return () => {
            cancelled = true;
            clearTimeout(timer);
        };
    }, [isLast, renderImage]);

    const getBlob = async (): Promise<Blob | null> => {
        if (imageBlob) return imageBlob;
        const rendered = await renderImage();
        if (rendered) setImageBlob(rendered);
        return rendered;
    };

    const shareOrDownload = async (blob: Blob): Promise<void> => {
        const file = new File([blob], fileName, { type: 'image/png' });
        if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
            try {
                await navigator.share({
                    files: [file],
                    title: `Mijn Samu Wrapped ${stats.year}`,
                    text: `Mijn Samu Wrapped ${stats.year}: ${stats.badges.featured.title} ${stats.badges.featured.emoji}`
                });
                return;
            } catch (error) {
                if (error instanceof DOMException && error.name === 'AbortError') return;
                // iOS Safari verlopen user-gesture (NotAllowedError) -> val netjes terug op download
                if (error instanceof DOMException && error.name === 'NotAllowedError') {
                    downloadBlob(blob, fileName);
                    return;
                }
                throw error;
            }
        }
        downloadBlob(blob, fileName);
    };

    const handleShare = async (): Promise<void> => {
        if (sharingRef.current) return;
        sharingRef.current = true;
        playWrappedSfx('click');
        setShareError(null);
        setSharing(true);
        try {
            const blob = imageBlob ?? (await getBlob());
            if (!blob) throw new Error('Render mislukt');
            await shareOrDownload(blob);
        } catch (error) {
            if (error instanceof DOMException && error.name === 'AbortError') return;
            setShareError('Delen lukte niet. Probeer het nog eens of gebruik Opslaan.');
        } finally {
            sharingRef.current = false;
            setSharing(false);
        }
    };

    const handleDownload = async (): Promise<void> => {
        if (sharingRef.current) return;
        sharingRef.current = true;
        playWrappedSfx('click');
        setShareError(null);
        setSharing(true);
        try {
            const blob = await getBlob();
            if (!blob) throw new Error('Render mislukt');
            downloadBlob(blob, fileName);
        } catch {
            setShareError('Opslaan lukte niet. Probeer het nog eens.');
        } finally {
            sharingRef.current = false;
            setSharing(false);
        }
    };

    const fromSlide = transition ? slides.at(transition.from) : undefined;
    const leaving = transition && fromSlide && !isLast && fromSlide.id !== 'summary' ? fromSlide : null;
    const dir: Direction = transition?.dir ?? 'next';
    const enterOffset = `${navId === 0 ? (intro ? INTRO_OFFSET_MS : 0) : ENTER_OFFSET_MS}ms`;
    const baseTheme = fromSlide ? fromSlide.theme : current.theme;

    const pageNumber = String(index + 1).padStart(2, '0');
    const pageTotal = String(slides.length).padStart(2, '0');

    return (
        <Box
            ref={dialogRef}
            tabIndex={-1}
            mod={{ 'wrapped-screen': true }}
            role="dialog"
            aria-modal="true"
            aria-label={`Samu Wrapped ${stats.year}`}
        >
            <Box
                mod={{ 'wrapped-frame': true, 'wrapped-theme': current.theme }}
                style={{ '--w-offset': enterOffset, '--w-intro': `${INTRO_OFFSET_MS - 250}ms` } as CSSProperties}
            >
                <Box mod={{ 'wrapped-base': true, 'wrapped-theme': baseTheme }} aria-hidden />
                {transition && (
                    <Box key={transition.id} mod={{ 'wrapped-wipe': transition.dir, 'wrapped-theme': current.theme }} aria-hidden>
                        <Box mod={{ 'wrapped-wipe-stripe': true }} />
                        <Box mod={{ 'wrapped-wipe-fill': true }} />
                    </Box>
                )}

                {intro && (
                    <Box mod={{ 'wrapped-intro': true }} onPointerDown={() => setIntro(false)} aria-hidden>
                        <Box mod={{ 'wrapped-intro-panel': 'geel' }} />
                        <Box mod={{ 'wrapped-intro-panel': 'paars' }} />
                        <Box mod={{ 'wrapped-intro-center': true }}>
                            <Box mod={{ 'wrapped-intro-mark': true }}>
                                <Image src={BEELDMERK.brand} alt="" fit="contain" h="100%" w="auto" />
                            </Box>
                            <Box mod={{ 'wrapped-intro-words': true }}>
                                <Text span inherit>Samu</Text>
                                <Text span inherit>Wrapped</Text>
                                <Text span inherit mod={{ 'wrapped-intro-year': true }}>{stats.year}</Text>
                            </Box>
                        </Box>
                    </Box>
                )}

                <Box mod={{ 'wrapped-top': true }}>
                    <Box mod={{ 'wrapped-progress': true }} aria-hidden>
                        {slides.map((s, i) => (
                            <Box key={s.id} mod={{ 'wrapped-segment': true }}>
                                {i < index && <Box mod={{ 'wrapped-fill': true }} />}
                                {i === index && (
                                    <Box
                                        key={`${s.id}-${index}`}
                                        mod={{ 'wrapped-fill': 'current' }}
                                        style={isLast || current.interactive ? undefined : {
                                            animation: `wrapped-progress ${SLIDE_DURATION_MS}ms linear forwards`,
                                            animationPlayState: paused || intro ? 'paused' : 'running'
                                        }}
                                        onAnimationEnd={next}
                                    />
                                )}
                            </Box>
                        ))}
                    </Box>
                    <Box mod={{ 'wrapped-header': true }}>
                        <Box mod={{ 'wrapped-brand': true }}>
                            <Box mod={{ 'wrapped-brand-mark': true }}>
                                <Image src={BEELDMERK[current.theme]} alt="" fit="contain" h="100%" w="auto" />
                            </Box>
                            <Text span inherit>Salve Mundi</Text>
                        </Box>
                        <Box mod={{ 'wrapped-header-actions': true }}>
                            {paused && <Pause size={16} role="img" aria-label="Gepauzeerd" />}
                            <UnstyledButton
                                mod={{ 'wrapped-sound': true }}
                                onClick={toggleMuted}
                                aria-label={muted ? 'Geluid aanzetten' : 'Geluid uitzetten'}
                                aria-pressed={muted}
                                title={muted ? 'Geluid aan (M)' : 'Geluid uit (M)'}
                            >
                                {muted ? <VolumeX size={22} /> : <Volume2 size={22} />}
                            </UnstyledButton>
                            <Link href={ROUTES.ACCOUNT} aria-label="Sluiten" data-wrapped-close="">
                                <X size={24} />
                            </Link>
                        </Box>
                    </Box>
                </Box>

                {isLast ? (
                    <Box mod={{ 'wrapped-summary': true }}>
                        <Box component="h2" mod={{ 'wrapped-summary-title': true, 'wrapped-reveal': true }} style={{ animationDelay: 'var(--w-offset, 0ms)' }}>Deel je Wrapped</Box>
                        <Box mod={{ 'wrapped-rise': true }} style={{ animationDelay: 'calc(var(--w-offset, 0ms) + 120ms)' }}>
                            <Box ref={cardRef}>
                                <WrappedShareCard stats={stats} />
                            </Box>
                        </Box>
                        <Box mod={{ 'wrapped-actions': true, 'wrapped-rise': true }} style={{ animationDelay: 'calc(var(--w-offset, 0ms) + 300ms)' }}>
                            <UnstyledButton mod={{ 'wrapped-btn': 'primary' }} onClick={() => void handleShare()} disabled={sharing}>
                                <Share2 size={18} /> Delen
                            </UnstyledButton>
                            <UnstyledButton mod={{ 'wrapped-btn': 'ghost' }} onClick={() => void handleDownload()} disabled={sharing}>
                                <Download size={18} /> Opslaan
                            </UnstyledButton>
                        </Box>
                        {shareError && <Text inherit mod={{ 'wrapped-error': true }} role="alert">{shareError}</Text>}
                        <Box mod={{ 'wrapped-links': true }}>
                            <UnstyledButton mod={{ 'wrapped-link': true }} onClick={prev}>
                                <ChevronLeft size={14} /> Vorige
                            </UnstyledButton>
                            <UnstyledButton mod={{ 'wrapped-link': true }} onClick={() => go(0)}>
                                <RotateCcw size={14} /> Opnieuw bekijken
                            </UnstyledButton>
                            <Link href={ROUTES.ACCOUNT} data-wrapped-link="">Terug naar profiel</Link>
                        </Box>
                    </Box>
                ) : (
                    <Box
                        mod={{ 'wrapped-stage': true }}
                        onPointerDown={onPointerDown}
                        onPointerUp={(e) => endPointer(e)}
                        onPointerCancel={(e) => endPointer(e, true)}
                        onContextMenu={(e) => e.preventDefault()}
                    >
                        {leaving && transition && (
                            <Box
                                key={`${leaving.id}-${transition.prevId}`}
                                mod={{ 'wrapped-slide': 'leaving', 'wrapped-theme': leaving.theme, 'wrapped-dir': dir }}
                                aria-hidden
                            >
                                {leaving.content}
                            </Box>
                        )}
                        <Box key={`${current.id}-${navId}`} mod={{ 'wrapped-slide': 'active' }}>
                            {current.content}
                        </Box>
                    </Box>
                )}

                {!isLast && (
                    <Box mod={{ 'wrapped-footer': true }}>
                        <Text span inherit>{index + 1}.0 {current.section}</Text>
                        <Text span inherit>{pageNumber} / {pageTotal}</Text>
                    </Box>
                )}

                {/* Stabiele aria-live regio (unmount nooit) voor screenreader-aankondigingen */}
                <VisuallyHidden role="status" aria-live="polite" aria-atomic="true">
                    Slide {index + 1} van {slides.length}: {current.section}
                </VisuallyHidden>
            </Box>
        </Box>
    );
}

function downloadBlob(blob: Blob, filename: string): void {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.rel = 'noopener';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
