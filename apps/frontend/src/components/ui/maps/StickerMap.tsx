'use client';

import { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { geoGraticule10, geoMercator, geoPath, type GeoContext, type GeoPermissibleObjects, type GeoProjection } from 'd3-geo';
import { feature, mesh } from 'topojson-client';
import { MapPin, Camera, X, Plus, Minus, RotateCcw, LocateFixed } from 'lucide-react';
import {
    ActionIcon,
    Box,
    Button,
    Card,
    Center,
    Divider,
    Drawer,
    Group,
    Loader,
    Paper,
    Stack,
    Text,
    Title,
    Tooltip,
    useComputedColorScheme,
} from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { formatDate } from '@/shared/lib/utils/date';
import MediaAsset from '@/components/ui/media/MediaAsset';
import { FallbackLogo } from '@/components/ui/media/FallbackLogo';
import { safeConsoleError } from '@/server/utils/logger';
import { normalizeCountryNameToDutch } from '@/features/stickers/utils/country-names';

import { type EnrichedUser } from '@/types/auth';
import { type StickerPublic } from '@salvemundi/validations';

interface StickerMapProps {
    stickers?: StickerPublic[];
    user?: EnrichedUser | null;
    selectedLocation?: { lat: number; lng: number } | null;
    filterCountry?: string;
    filterCity?: string;
}

type RawTopology = Parameters<typeof mesh>[0];

interface WorldGeometry {
    countries: ReturnType<typeof feature>;
    borders: ReturnType<typeof mesh>;
}

interface CachedMapPaths {
    countries: Path2D;
    borders: Path2D;
    graticule: Path2D;
}

interface ThemeColors {
    ocean: string;
    land: string;
    border: string;
}

interface ViewportState {
    zoom: number;
    panX: number;
    panY: number;
}

interface BaseStickerPoint {
    sticker: StickerPublic;
    bx: number;
    by: number;
}

interface MarkerCluster {
    id: string;
    bx: number;
    by: number;
    lng: number;
    lat: number;
    stickers: StickerPublic[];
}

const MIN_ZOOM = 1;
const MAX_ZOOM = 32;
const DEFAULT_ZOOM = 1.15;
const CLUSTER_RADIUS_PX = 36;
const DEFAULT_CENTER_LNG = 10;
const DEFAULT_CENTER_LAT = 30;
const WHEEL_COMMIT_DELAY_MS = 120;
const GRATICULE = geoGraticule10();

let cachedWorldPromise: Promise<WorldGeometry> | null = null;

function loadWorldGeometry(): Promise<WorldGeometry> {
    if (!cachedWorldPromise) {
        cachedWorldPromise = fetch('/map/countries-50m.json')
            .then(async (res) => {
                if (!res.ok) {
                    throw new Error(`HTTP ${res.status}`);
                }
                const topology = (await res.json()) as RawTopology;
                const countriesObj = topology.objects.countries;
                const countries = feature(topology, countriesObj);
                const borders = mesh(topology, countriesObj as Parameters<typeof mesh>[1], (a, b) => a !== b);
                return { countries, borders };
            })
            .catch((err: unknown) => {
                cachedWorldPromise = null;
                throw err;
            });
    }
    return cachedWorldPromise;
}

function buildPath2D(projection: GeoProjection, object: GeoPermissibleObjects): Path2D {
    const path = new Path2D();
    const context: GeoContext = {
        beginPath: () => {},
        moveTo: (x, y) => path.moveTo(x, y),
        lineTo: (x, y) => path.lineTo(x, y),
        closePath: () => path.closePath(),
        arc: (x, y, r, start, end) => path.arc(x, y, r, start, end),
    };
    geoPath(projection, context)(object);
    return path;
}

function getBaseScale(width: number, height: number): number {
    return Math.max(width / (2 * Math.PI), height / (Math.PI * 1.45), 110);
}

function clampPan(panX: number, panY: number, width: number, height: number, zoom: number): { panX: number; panY: number } {
    const maxX = width * 0.55 * zoom;
    const maxY = height * 0.48 * zoom;
    return {
        panX: Math.max(-maxX, Math.min(maxX, panX)),
        panY: Math.max(-maxY, Math.min(maxY, panY)),
    };
}

function projectToScreen(
    bx: number,
    by: number,
    width: number,
    height: number,
    viewport: ViewportState,
): { x: number; y: number } {
    const halfW = width / 2;
    const halfH = height / 2;
    return {
        x: halfW + viewport.panX + (bx - halfW) * viewport.zoom,
        y: halfH + viewport.panY + (by - halfH) * viewport.zoom,
    };
}

function formatMarkerTransform(x: number, y: number): string {
    return `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -50%)`;
}

function computeCenterViewport(lng: number, lat: number, zoom: number, width: number, height: number): ViewportState {
    const baseScale = getBaseScale(width, height);
    const baseProj = geoMercator().scale(baseScale).translate([width / 2, height / 2]);
    const basePt = baseProj([lng, lat]);
    if (!basePt) {
        return { zoom, panX: 0, panY: 0 };
    }
    const rawPanX = -(basePt[0] - width / 2) * zoom;
    const rawPanY = -(basePt[1] - height / 2) * zoom;
    const clamped = clampPan(rawPanX, rawPanY, width, height, zoom);
    return { zoom, panX: clamped.panX, panY: clamped.panY };
}

interface StickerPopupContentProps {
    sticker: StickerPublic;
    showImage: boolean;
    onShowImage: () => void;
    onClose?: () => void;
}

function StickerPopupContent({ sticker, showImage, onShowImage, onClose }: StickerPopupContentProps) {
    return (
        <Stack gap="md" pos="relative">
            {onClose && (
                <ActionIcon
                    type="button"
                    size="sm"
                    pos="absolute"
                    top={0}
                    right={0}
                    onClick={onClose}
                    aria-label="Sluiten"
                >
                    <X size={16} />
                </ActionIcon>
            )}

            <Group gap="sm" pr={onClose ? 'lg' : 0} wrap="nowrap">
                {sticker.user_created?.avatar ? (
                    <Box
                        pos="relative"
                        w={44}
                        h={44}
                        style={{
                            flexShrink: 0,
                            overflow: 'hidden',
                            borderRadius: '9999px',
                            border: '2px solid var(--mantine-color-brand-light)',
                        }}
                    >
                        <MediaAsset
                            asset={sticker.user_created.avatar}
                            alt="avatar"
                            width={128}
                            height={128}
                            className="object-cover"
                            style={{ width: '100%', height: '100%' }}
                        />
                    </Box>
                ) : (
                    <Box
                        pos="relative"
                        w={44}
                        h={44}
                        p={6}
                        bg="var(--mantine-color-body)"
                        style={{
                            flexShrink: 0,
                            overflow: 'hidden',
                            borderRadius: '9999px',
                            border: '2px solid var(--mantine-color-brand-light)',
                        }}
                    >
                        <Box pos="relative" w="100%" h="100%">
                            <FallbackLogo className="object-contain" />
                        </Box>
                    </Box>
                )}
                <Stack gap={2} miw={0} flex={1}>
                    <Title order={4} size="sm" lineClamp={1}>
                        {sticker.location_name === 'Imported'
                            ? (sticker.city || sticker.address || 'Imported')
                            : (sticker.location_name || 'Sticker Locatie')}
                    </Title>
                    <Text size="xs" c="dimmed" truncate>
                        {[sticker.city || sticker.address, normalizeCountryNameToDutch(sticker.country)].filter(Boolean).join(', ')}
                    </Text>
                </Stack>
            </Group>

            {sticker.description && (
                <Paper p="xs" bg="var(--mantine-color-body)">
                    <Text size="xs" style={{ overflowWrap: 'break-word' }}>
                        {sticker.description}
                    </Text>
                </Paper>
            )}

            {sticker.image && (
                showImage ? (
                    <Box
                        pos="relative"
                        h={{ base: 180, sm: 192 }}
                        w="100%"
                        style={{
                            overflow: 'hidden',
                            borderRadius: 'var(--mantine-radius-md)',
                            border: '1px solid var(--mantine-color-default-border)',
                        }}
                    >
                        <MediaAsset
                            asset={sticker.image}
                            alt="Sticker proof"
                            fill
                            sizes="(max-width: 640px) 90vw, 320px"
                            className="object-cover"
                        />
                    </Box>
                ) : (
                    <Button
                        type="button"
                        fullWidth
                        size="xs"
                        leftSection={<Camera size={14} />}
                        onClick={onShowImage}
                    >
                        Bekijk Foto Bewijs
                    </Button>
                )
            )}

            <Divider />

            <Stack gap={2}>
                <Text size="xs" c="dimmed" suppressHydrationWarning>
                    Toegevoegd op {formatDate(sticker.date_created)}
                </Text>
                {sticker.user_created && (
                    <Text size="xs" c="dimmed">
                        Door: {sticker.user_created.first_name || 'Anonieme'} {sticker.user_created.last_name || 'Plakker'}
                    </Text>
                )}
            </Stack>
        </Stack>
    );
}

export default function StickerMap({
    stickers = [],
    user,
    selectedLocation,
    filterCountry,
    filterCity,
}: StickerMapProps) {
    const containerRef = useRef<HTMLDivElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const markerElsRef = useRef<Map<string, HTMLDivElement>>(new Map());
    const userPinElRef = useRef<HTMLDivElement>(null);
    const selectedPinElRef = useRef<HTMLDivElement>(null);

    const [size, setSize] = useState<{ width: number; height: number }>({ width: 0, height: 0 });
    const [world, setWorld] = useState<WorldGeometry | null>(null);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [committedViewport, setCommittedViewport] = useState<ViewportState>({ zoom: DEFAULT_ZOOM, panX: 0, panY: 0 });
    const [isDragging, setIsDragging] = useState(false);
    const [userLocation, setUserLocation] = useState<{ lat: number; lng: number } | null>(null);
    const [isLocating, setIsLocating] = useState(false);
    const [popupInfo, setPopupInfo] = useState<StickerPublic | null>(null);
    const [showImage, setShowImage] = useState(false);

    const viewportRef = useRef<ViewportState>({ zoom: DEFAULT_ZOOM, panX: 0, panY: 0 });
    const themeColorsRef = useRef<ThemeColors>({
        ocean: 'rgb(30, 18, 33)',
        land: 'rgb(54, 33, 58)',
        border: 'rgba(147, 102, 149, 0.45)',
    });
    const rafIdRef = useRef<number>(0);
    const wheelCommitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const hasInitializedViewport = useRef(false);
    const activePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
    const lastPinchRef = useRef<{ dist: number; midX: number; midY: number } | null>(null);
    const dragAnchorRef = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);

    const computedColorScheme = useComputedColorScheme('dark', { getInitialValueInEffect: true });
    const isMobile = useMediaQuery('(max-width: 48em)');

    useEffect(() => {
        let mounted = true;
        loadWorldGeometry()
            .then((data) => {
                if (mounted) {
                    setWorld(data);
                    setLoadError(null);
                }
            })
            .catch((err: unknown) => {
                if (mounted) {
                    setLoadError('Kaartdata kon niet worden geladen.');
                }
                safeConsoleError('[StickerMap.tsx][loadWorldGeometry] ', err instanceof Error ? err.message : String(err));
            });
        return () => {
            mounted = false;
        };
    }, []);

    useEffect(() => {
        const el = containerRef.current;
        if (!el) return;

        let resizeRaf = 0;
        const measure = () => {
            const rect = el.getBoundingClientRect();
            const width = Math.round(rect.width);
            const height = Math.round(rect.height);
            if (width > 0 && height > 0) {
                setSize((prev) => (prev.width === width && prev.height === height ? prev : { width, height }));
                if (!hasInitializedViewport.current) {
                    hasInitializedViewport.current = true;
                    const initial = computeCenterViewport(DEFAULT_CENTER_LNG, DEFAULT_CENTER_LAT, DEFAULT_ZOOM, width, height);
                    viewportRef.current = initial;
                    setCommittedViewport(initial);
                }
            }
        };

        measure();
        const observer = new ResizeObserver(() => {
            cancelAnimationFrame(resizeRaf);
            resizeRaf = requestAnimationFrame(measure);
        });
        observer.observe(el);

        return () => {
            cancelAnimationFrame(resizeRaf);
            observer.disconnect();
        };
    }, []);

    const baseProjection = useMemo(() => {
        if (size.width === 0 || size.height === 0) return null;
        return geoMercator()
            .scale(getBaseScale(size.width, size.height))
            .translate([size.width / 2, size.height / 2]);
    }, [size.width, size.height]);

    const cachedPaths = useMemo<CachedMapPaths | null>(() => {
        if (!world || !baseProjection) return null;
        return {
            countries: buildPath2D(baseProjection, world.countries),
            borders: buildPath2D(baseProjection, world.borders),
            graticule: buildPath2D(baseProjection, GRATICULE),
        };
    }, [world, baseProjection]);

    const filteredStickers = useMemo(() => {
        const countryQuery = filterCountry?.trim().toLowerCase() ?? '';
        const cityQuery = filterCity?.trim().toLowerCase() ?? '';

        return stickers.filter((sticker) => {
            if (!Number.isFinite(sticker.latitude) || !Number.isFinite(sticker.longitude)) {
                return false;
            }
            if (countryQuery) {
                const rawCountry = (sticker.country || '').toLowerCase();
                const dutchCountry = normalizeCountryNameToDutch(sticker.country).toLowerCase();
                if (!rawCountry.includes(countryQuery) && !dutchCountry.includes(countryQuery)) {
                    return false;
                }
            }
            if (cityQuery && !(sticker.city || '').toLowerCase().includes(cityQuery)) {
                return false;
            }
            return true;
        });
    }, [stickers, filterCountry, filterCity]);

    const basePoints = useMemo<BaseStickerPoint[]>(() => {
        if (!baseProjection) return [];
        const points: BaseStickerPoint[] = [];
        for (const sticker of filteredStickers) {
            const pt = baseProjection([sticker.longitude, sticker.latitude]);
            if (pt) {
                points.push({ sticker, bx: pt[0], by: pt[1] });
            }
        }
        return points;
    }, [filteredStickers, baseProjection]);

    const clusters = useMemo<MarkerCluster[]>(() => {
        if (basePoints.length === 0) return [];
        const result: MarkerCluster[] = [];
        const zoom = committedViewport.zoom;
        const shouldCluster = zoom < 24;
        const baseRadius = CLUSTER_RADIUS_PX / zoom;

        for (const pt of basePoints) {
            if (shouldCluster) {
                const existing = result.find((cluster) => Math.hypot(cluster.bx - pt.bx, cluster.by - pt.by) < baseRadius);
                if (existing) {
                    const count = existing.stickers.length;
                    const nextCount = count + 1;
                    existing.bx = (existing.bx * count + pt.bx) / nextCount;
                    existing.by = (existing.by * count + pt.by) / nextCount;
                    existing.lng = (existing.lng * count + pt.sticker.longitude) / nextCount;
                    existing.lat = (existing.lat * count + pt.sticker.latitude) / nextCount;
                    existing.stickers.push(pt.sticker);
                    continue;
                }
            }

            result.push({
                id: String(pt.sticker.id),
                bx: pt.bx,
                by: pt.by,
                lng: pt.sticker.longitude,
                lat: pt.sticker.latitude,
                stickers: [pt.sticker],
            });
        }
        return result;
    }, [basePoints, committedViewport.zoom]);

    const selectedBasePoint = useMemo(() => {
        if (!selectedLocation || !baseProjection) return null;
        return baseProjection([selectedLocation.lng, selectedLocation.lat]);
    }, [selectedLocation, baseProjection]);

    const userBasePoint = useMemo(() => {
        if (!userLocation || !baseProjection) return null;
        return baseProjection([userLocation.lng, userLocation.lat]);
    }, [userLocation, baseProjection]);

    const clustersRef = useRef<MarkerCluster[]>(clusters);
    const selectedBaseRef = useRef<[number, number] | null>(selectedBasePoint);
    const userBaseRef = useRef<[number, number] | null>(userBasePoint);

    useEffect(() => {
        clustersRef.current = clusters;
    }, [clusters]);

    useEffect(() => {
        selectedBaseRef.current = selectedBasePoint;
    }, [selectedBasePoint]);

    useEffect(() => {
        userBaseRef.current = userBasePoint;
    }, [userBasePoint]);

    const renderFrame = useCallback(() => {
        const canvas = canvasRef.current;
        if (!canvas || !cachedPaths || size.width === 0 || size.height === 0) return;

        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const vp = viewportRef.current;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const colors = themeColorsRef.current;
        const halfW = size.width / 2;
        const halfH = size.height / 2;

        ctx.save();
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

        ctx.fillStyle = colors.ocean;
        ctx.fillRect(0, 0, size.width, size.height);

        ctx.translate(halfW + vp.panX, halfH + vp.panY);
        ctx.scale(vp.zoom, vp.zoom);
        ctx.translate(-halfW, -halfH);

        ctx.strokeStyle = colors.border;
        ctx.globalAlpha = 0.25;
        ctx.lineWidth = 0.75 / vp.zoom;
        ctx.stroke(cachedPaths.graticule);

        ctx.globalAlpha = 1;
        ctx.fillStyle = colors.land;
        ctx.fill(cachedPaths.countries);
        ctx.strokeStyle = colors.border;
        ctx.lineWidth = 1 / vp.zoom;
        ctx.stroke(cachedPaths.countries);

        ctx.globalAlpha = 0.7;
        ctx.lineWidth = 0.85 / vp.zoom;
        ctx.stroke(cachedPaths.borders);

        ctx.restore();

        const pad = 48;
        for (const cluster of clustersRef.current) {
            const key = cluster.stickers.length > 1 ? `cluster-${cluster.id}` : cluster.id;
            const el = markerElsRef.current.get(key);
            if (!el) continue;
            const screen = projectToScreen(cluster.bx, cluster.by, size.width, size.height, vp);
            const isVisible = screen.x >= -pad && screen.x <= size.width + pad && screen.y >= -pad && screen.y <= size.height + pad;
            el.style.visibility = isVisible ? 'visible' : 'hidden';
            if (isVisible) {
                el.style.transform = formatMarkerTransform(screen.x, screen.y);
            }
        }

        if (userPinElRef.current && userBaseRef.current) {
            const screen = projectToScreen(userBaseRef.current[0], userBaseRef.current[1], size.width, size.height, vp);
            userPinElRef.current.style.transform = formatMarkerTransform(screen.x, screen.y);
        }

        if (selectedPinElRef.current && selectedBaseRef.current) {
            const screen = projectToScreen(selectedBaseRef.current[0], selectedBaseRef.current[1], size.width, size.height, vp);
            selectedPinElRef.current.style.transform = formatMarkerTransform(screen.x, screen.y);
        }
    }, [cachedPaths, size.width, size.height]);

    const scheduleRender = useCallback(() => {
        if (rafIdRef.current !== 0) return;
        rafIdRef.current = requestAnimationFrame(() => {
            rafIdRef.current = 0;
            renderFrame();
        });
    }, [renderFrame]);

    useEffect(() => {
        return () => {
            if (rafIdRef.current !== 0) {
                cancelAnimationFrame(rafIdRef.current);
                rafIdRef.current = 0;
            }
            if (wheelCommitTimerRef.current) {
                clearTimeout(wheelCommitTimerRef.current);
                wheelCommitTimerRef.current = null;
            }
        };
    }, []);

    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas || size.width === 0 || size.height === 0) return;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = Math.round(size.width * dpr);
        canvas.height = Math.round(size.height * dpr);
        scheduleRender();
    }, [size.width, size.height, scheduleRender]);

    useEffect(() => {
        const rootStyles = getComputedStyle(document.documentElement);
        const isDark = computedColorScheme === 'dark';
        themeColorsRef.current = {
            ocean: rootStyles.getPropertyValue('--mantine-color-body').trim() || (isDark ? 'rgb(30, 18, 33)' : 'rgb(240, 241, 249)'),
            land: rootStyles.getPropertyValue('--mantine-color-default').trim() || (isDark ? 'rgb(54, 33, 58)' : 'rgb(255, 255, 255)'),
            border: rootStyles.getPropertyValue('--mantine-color-default-border').trim() || (isDark ? 'rgba(147, 102, 149, 0.45)' : 'rgba(90, 55, 97, 0.28)'),
        };
        scheduleRender();
    }, [computedColorScheme, scheduleRender]);

    useEffect(() => {
        scheduleRender();
    }, [cachedPaths, clusters, selectedBasePoint, userBasePoint, committedViewport, scheduleRender]);

    const applyAndCommitViewport = useCallback((next: ViewportState) => {
        viewportRef.current = next;
        scheduleRender();
        setCommittedViewport(next);
    }, [scheduleRender]);

    useEffect(() => {
        if (!selectedLocation || size.width === 0 || size.height === 0) return;
        const targetZoom = Math.max(viewportRef.current.zoom, 4);
        applyAndCommitViewport(computeCenterViewport(selectedLocation.lng, selectedLocation.lat, targetZoom, size.width, size.height));
    }, [selectedLocation, size.width, size.height, applyAndCommitViewport]);

    const zoomAroundPoint = useCallback((factor: number, focalX: number, focalY: number, immediateCommit: boolean) => {
        if (size.width === 0 || size.height === 0) return;
        const prev = viewportRef.current;
        const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, prev.zoom * factor));
        const ratio = nextZoom / prev.zoom;
        const rawPanX = (focalX - size.width / 2) - (focalX - size.width / 2 - prev.panX) * ratio;
        const rawPanY = (focalY - size.height / 2) - (focalY - size.height / 2 - prev.panY) * ratio;
        const clamped = clampPan(rawPanX, rawPanY, size.width, size.height, nextZoom);
        const next: ViewportState = { zoom: nextZoom, panX: clamped.panX, panY: clamped.panY };

        viewportRef.current = next;
        scheduleRender();

        if (immediateCommit) {
            setCommittedViewport(next);
            return;
        }

        if (wheelCommitTimerRef.current) {
            clearTimeout(wheelCommitTimerRef.current);
        }
        wheelCommitTimerRef.current = setTimeout(() => {
            setCommittedViewport({ ...viewportRef.current });
        }, WHEEL_COMMIT_DELAY_MS);
    }, [size.width, size.height, scheduleRender]);

    const handleZoomIn = useCallback(() => {
        zoomAroundPoint(1.6, size.width / 2, size.height / 2, true);
    }, [zoomAroundPoint, size.width, size.height]);

    const handleZoomOut = useCallback(() => {
        zoomAroundPoint(1 / 1.6, size.width / 2, size.height / 2, true);
    }, [zoomAroundPoint, size.width, size.height]);

    const handleResetView = useCallback(() => {
        if (size.width === 0 || size.height === 0) return;
        applyAndCommitViewport(computeCenterViewport(DEFAULT_CENTER_LNG, DEFAULT_CENTER_LAT, DEFAULT_ZOOM, size.width, size.height));
        setPopupInfo(null);
        setShowImage(false);
    }, [size.width, size.height, applyAndCommitViewport]);

    const handleLocateMe = useCallback(() => {
        if (!('geolocation' in navigator) || size.width === 0 || size.height === 0) return;
        setIsLocating(true);
        navigator.geolocation.getCurrentPosition(
            (pos) => {
                const { latitude, longitude } = pos.coords;
                setUserLocation({ lat: latitude, lng: longitude });
                applyAndCommitViewport(computeCenterViewport(longitude, latitude, 6, size.width, size.height));
                setIsLocating(false);
            },
            () => {
                setIsLocating(false);
            },
            { enableHighAccuracy: true, timeout: 10000 }
        );
    }, [size.width, size.height, applyAndCommitViewport]);

    useEffect(() => {
        const el = containerRef.current;
        if (!el) return;

        const onWheel = (e: WheelEvent) => {
            if (isMobile) return;
            e.preventDefault();
            const rect = el.getBoundingClientRect();
            const focalX = e.clientX - rect.left;
            const focalY = e.clientY - rect.top;
            const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
            zoomAroundPoint(factor, focalX, focalY, false);
        };

        el.addEventListener('wheel', onWheel, { passive: false });
        return () => {
            el.removeEventListener('wheel', onWheel);
        };
    }, [isMobile, zoomAroundPoint]);

    const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
        const target = e.target as HTMLElement | null;
        if (target?.closest('[data-map-interactive="true"]')) return;

        const rect = containerRef.current?.getBoundingClientRect();
        if (!rect) return;
        const localX = e.clientX - rect.left;
        const localY = e.clientY - rect.top;

        activePointersRef.current.set(e.pointerId, { x: localX, y: localY });

        if (activePointersRef.current.size === 2) {
            const pts = Array.from(activePointersRef.current.values());
            const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
            lastPinchRef.current = {
                dist: Math.max(dist, 1),
                midX: (pts[0].x + pts[1].x) / 2,
                midY: (pts[0].y + pts[1].y) / 2,
            };
            dragAnchorRef.current = null;
            setIsDragging(true);
            return;
        }

        if (e.pointerType === 'touch' && viewportRef.current.zoom <= 1.2) {
            return;
        }

        e.currentTarget.setPointerCapture(e.pointerId);
        dragAnchorRef.current = {
            x: localX,
            y: localY,
            panX: viewportRef.current.panX,
            panY: viewportRef.current.panY,
        };
        setIsDragging(true);
    };

    const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
        if (!activePointersRef.current.has(e.pointerId)) return;
        const rect = containerRef.current?.getBoundingClientRect();
        if (!rect || size.width === 0 || size.height === 0) return;

        const localX = e.clientX - rect.left;
        const localY = e.clientY - rect.top;
        activePointersRef.current.set(e.pointerId, { x: localX, y: localY });

        if (activePointersRef.current.size === 2 && lastPinchRef.current) {
            const pts = Array.from(activePointersRef.current.values());
            const dist = Math.max(Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y), 1);
            const midX = (pts[0].x + pts[1].x) / 2;
            const midY = (pts[0].y + pts[1].y) / 2;
            const scaleFactor = dist / lastPinchRef.current.dist;
            const dx = midX - lastPinchRef.current.midX;
            const dy = midY - lastPinchRef.current.midY;

            const prev = viewportRef.current;
            const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, prev.zoom * scaleFactor));
            const ratio = nextZoom / prev.zoom;
            const rawPanX = (midX - size.width / 2) - (midX - size.width / 2 - prev.panX) * ratio + dx;
            const rawPanY = (midY - size.height / 2) - (midY - size.height / 2 - prev.panY) * ratio + dy;
            const clamped = clampPan(rawPanX, rawPanY, size.width, size.height, nextZoom);
            viewportRef.current = { zoom: nextZoom, panX: clamped.panX, panY: clamped.panY };
            lastPinchRef.current = { dist, midX, midY };
            scheduleRender();
            return;
        }

        if (dragAnchorRef.current) {
            const dx = localX - dragAnchorRef.current.x;
            const dy = localY - dragAnchorRef.current.y;
            const prev = viewportRef.current;
            const clamped = clampPan(dragAnchorRef.current.panX + dx, dragAnchorRef.current.panY + dy, size.width, size.height, prev.zoom);
            viewportRef.current = { ...prev, panX: clamped.panX, panY: clamped.panY };
            scheduleRender();
        }
    };

    const handlePointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
        activePointersRef.current.delete(e.pointerId);
        if (activePointersRef.current.size < 2) {
            lastPinchRef.current = null;
        }
        if (activePointersRef.current.size === 0) {
            const wasDragging = dragAnchorRef.current !== null || isDragging;
            dragAnchorRef.current = null;
            setIsDragging(false);
            if (wasDragging) {
                setCommittedViewport({ ...viewportRef.current });
            }
        }
    };

    const registerMarkerEl = useCallback((key: string, el: HTMLDivElement | null) => {
        if (el) {
            markerElsRef.current.set(key, el);
        } else {
            markerElsRef.current.delete(key);
        }
    }, []);

    const allowSingleFingerPan = !isMobile || committedViewport.zoom > 1.2;

    return (
        <Box
            ref={containerRef}
            pos="relative"
            w="100%"
            h="100%"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerEnd}
            onPointerCancel={handlePointerEnd}
            style={{
                zIndex: 0,
                overflow: 'hidden',
                borderRadius: 'var(--mantine-radius-lg)',
                border: '1px solid var(--mantine-color-default-border)',
                boxShadow: 'var(--mantine-shadow-md)',
                cursor: isDragging ? 'grabbing' : 'grab',
                touchAction: allowSingleFingerPan ? 'none' : 'pan-y',
                userSelect: 'none',
            }}
        >
            <Box
                component="canvas"
                ref={canvasRef}
                pos="absolute"
                inset={0}
                w="100%"
                h="100%"
                style={{ display: 'block' }}
            />

            {!world && !loadError && (
                <Center pos="absolute" inset={0} bg="var(--mantine-color-default)" style={{ zIndex: 10 }}>
                    <Stack align="center" gap="sm">
                        <Loader size="md" />
                        <Text size="xs" fw={700} tt="uppercase" c="dimmed" style={{ letterSpacing: '0.12em' }}>
                            Kaart Laden...
                        </Text>
                    </Stack>
                </Center>
            )}

            {loadError && (
                <Center pos="absolute" inset={0} bg="var(--mantine-color-default)" p="md" style={{ zIndex: 10 }}>
                    <Text size="sm" c="error" fw={600} ta="center">
                        {loadError}
                    </Text>
                </Center>
            )}

            <Stack
                gap="xs"
                pos="absolute"
                top={{ base: 60, md: 16 }}
                right={12}
                data-map-interactive="true"
                style={{ zIndex: 40 }}
            >
                <Tooltip label="Zoom in" position="left">
                    <ActionIcon
                        type="button"
                        size="lg"
                        variant="default"
                        onClick={handleZoomIn}
                        disabled={committedViewport.zoom >= MAX_ZOOM}
                        aria-label="Zoom in"
                    >
                        <Plus size={18} />
                    </ActionIcon>
                </Tooltip>
                <Tooltip label="Zoom uit" position="left">
                    <ActionIcon
                        type="button"
                        size="lg"
                        variant="default"
                        onClick={handleZoomOut}
                        disabled={committedViewport.zoom <= MIN_ZOOM}
                        aria-label="Zoom uit"
                    >
                        <Minus size={18} />
                    </ActionIcon>
                </Tooltip>
                <Tooltip label="Reset weergave" position="left">
                    <ActionIcon
                        type="button"
                        size="lg"
                        variant="default"
                        onClick={handleResetView}
                        aria-label="Reset weergave"
                    >
                        <RotateCcw size={16} />
                    </ActionIcon>
                </Tooltip>
                <Tooltip label="Mijn locatie" position="left">
                    <ActionIcon
                        type="button"
                        size="lg"
                        variant="default"
                        loading={isLocating}
                        onClick={handleLocateMe}
                        aria-label="Mijn locatie"
                    >
                        <LocateFixed size={16} />
                    </ActionIcon>
                </Tooltip>
            </Stack>

            {clusters.map((cluster) => {
                const isCluster = cluster.stickers.length > 1;
                const key = isCluster ? `cluster-${cluster.id}` : cluster.id;
                const initialScreen = size.width > 0 && size.height > 0
                    ? projectToScreen(cluster.bx, cluster.by, size.width, size.height, committedViewport)
                    : { x: -100, y: -100 };

                if (isCluster) {
                    return (
                        <Box
                            key={key}
                            ref={(el) => registerMarkerEl(key, el)}
                            pos="absolute"
                            top={0}
                            left={0}
                            data-map-interactive="true"
                            onClick={() => {
                                if (size.width === 0 || size.height === 0) return;
                                const nextZoom = Math.min(MAX_ZOOM, Math.max(viewportRef.current.zoom * 2.2, 3));
                                applyAndCommitViewport(computeCenterViewport(cluster.lng, cluster.lat, nextZoom, size.width, size.height));
                            }}
                            style={{
                                transform: formatMarkerTransform(initialScreen.x, initialScreen.y),
                                willChange: 'transform',
                                zIndex: 20,
                                cursor: 'pointer',
                            }}
                        >
                            <Center
                                w={44}
                                h={44}
                                bg="var(--mantine-color-brand-filled)"
                                c="white"
                                style={{
                                    borderRadius: '9999px',
                                    border: '3px solid var(--mantine-color-white)',
                                    boxShadow: 'var(--shadow-map-pin)',
                                }}
                            >
                                <Text size="xs" fw={800} c="white">
                                    {cluster.stickers.length}
                                </Text>
                            </Center>
                        </Box>
                    );
                }

                const sticker = cluster.stickers[0];
                const isMine = Boolean(user && sticker.user_created?.id && String(user.id) === String(sticker.user_created.id));
                const hasAvatar = Boolean(sticker.user_created?.avatar);

                return (
                    <Box
                        key={key}
                        ref={(el) => registerMarkerEl(key, el)}
                        pos="absolute"
                        top={0}
                        left={0}
                        data-map-interactive="true"
                        onClick={() => {
                            setShowImage(false);
                            setPopupInfo(sticker);
                        }}
                        style={{
                            transform: formatMarkerTransform(initialScreen.x, initialScreen.y),
                            willChange: 'transform',
                            zIndex: popupInfo?.id === sticker.id ? 30 : 20,
                            cursor: 'pointer',
                        }}
                    >
                        <Box pos="relative" w={44} h={44}>
                            <Box
                                pos="relative"
                                w={44}
                                h={44}
                                bg="var(--mantine-color-default)"
                                style={{
                                    overflow: 'hidden',
                                    borderRadius: '9999px',
                                    border: isMine ? '3px solid var(--mantine-color-accent-filled)' : '3px solid var(--mantine-color-white)',
                                    boxShadow: isMine
                                        ? 'var(--shadow-map-pin-mine)'
                                        : 'var(--shadow-map-pin)',
                                }}
                            >
                                {hasAvatar ? (
                                    <MediaAsset
                                        asset={sticker.user_created?.avatar}
                                        alt="User"
                                        width={128}
                                        height={128}
                                        className="object-cover"
                                        style={{ width: '100%', height: '100%' }}
                                    />
                                ) : (
                                    <Box pos="relative" w="100%" h="100%" p={8}>
                                        <FallbackLogo className="object-contain" />
                                    </Box>
                                )}
                            </Box>
                            <Box
                                pos="absolute"
                                bottom={-2}
                                right={-2}
                                w={14}
                                h={14}
                                bg={isMine ? 'var(--mantine-color-accent-filled)' : 'var(--mantine-color-brand-filled)'}
                                style={{
                                    borderRadius: '9999px',
                                    border: '2px solid var(--mantine-color-white)',
                                    boxShadow: 'var(--shadow-map-badge)',
                                }}
                            />
                        </Box>
                    </Box>
                );
            })}

            {userBasePoint && size.width > 0 && size.height > 0 && (
                <Box
                    ref={userPinElRef}
                    pos="absolute"
                    top={0}
                    left={0}
                    style={{
                        transform: (() => {
                            const pt = projectToScreen(userBasePoint[0], userBasePoint[1], size.width, size.height, committedViewport);
                            return formatMarkerTransform(pt.x, pt.y);
                        })(),
                        willChange: 'transform',
                        zIndex: 25,
                        pointerEvents: 'none',
                    }}
                >
                    <Box
                        w={16}
                        h={16}
                        bg="var(--mantine-color-brand-filled)"
                        style={{
                            borderRadius: '9999px',
                            border: '3px solid var(--mantine-color-white)',
                            boxShadow: 'var(--mantine-shadow-md)',
                        }}
                    />
                </Box>
            )}

            {selectedBasePoint && size.width > 0 && size.height > 0 && (
                <Box
                    ref={selectedPinElRef}
                    pos="absolute"
                    top={0}
                    left={0}
                    style={{
                        transform: (() => {
                            const pt = projectToScreen(selectedBasePoint[0], selectedBasePoint[1], size.width, size.height, committedViewport);
                            return formatMarkerTransform(pt.x, pt.y);
                        })(),
                        willChange: 'transform',
                        zIndex: 35,
                        pointerEvents: 'none',
                    }}
                >
                    <Center
                        w={46}
                        h={46}
                        bg="var(--mantine-color-brand-filled)"
                        c="white"
                        style={{
                            borderRadius: '9999px',
                            border: '3px solid var(--mantine-color-white)',
                            boxShadow: 'var(--mantine-shadow-xl)',
                        }}
                    >
                        <MapPin size={22} />
                    </Center>
                </Box>
            )}

            {popupInfo && !isMobile && (
                <Card
                    p="md"
                    shadow="xl"
                    w={340}
                    maw="calc(100% - 32px)"
                    pos="absolute"
                    bottom={16}
                    right={16}
                    data-map-interactive="true"
                    style={{ zIndex: 60 }}
                >
                    <StickerPopupContent
                        sticker={popupInfo}
                        showImage={showImage}
                        onShowImage={() => setShowImage(true)}
                        onClose={() => {
                            setPopupInfo(null);
                            setShowImage(false);
                        }}
                    />
                </Card>
            )}

            <Drawer
                opened={Boolean(popupInfo) && isMobile}
                onClose={() => {
                    setPopupInfo(null);
                    setShowImage(false);
                }}
                position="bottom"
                size="auto"
                zIndex={220}
                title={
                    <Text size="xs" fw={700} tt="uppercase" c="dimmed" style={{ letterSpacing: '0.15em' }}>
                        Sticker Details
                    </Text>
                }
            >
                {popupInfo && (
                    <StickerPopupContent
                        sticker={popupInfo}
                        showImage={showImage}
                        onShowImage={() => setShowImage(true)}
                    />
                )}
            </Drawer>
        </Box>
    );
}
