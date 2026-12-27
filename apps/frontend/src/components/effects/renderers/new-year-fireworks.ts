import { BRAND_COLORS } from '@/lib/config/theme';
import type {
    SeasonalCanvasRenderer,
    SeasonalColorScheme,
    SeasonalEffectIntensity,
} from './types';

interface PaletteConfig {
    readonly colors: readonly string[];
    readonly trailColor: string;
    readonly coreColor: string;
    readonly baseAlpha: number;
    readonly glowAlpha: number;
    readonly trailAlpha: number;
}

const DARK_PALETTE: PaletteConfig = {
    colors: [
        BRAND_COLORS.accent,
        BRAND_COLORS.lightPurple,
        BRAND_COLORS.lightBase,
        BRAND_COLORS.error,
        BRAND_COLORS.success,
    ],
    trailColor: BRAND_COLORS.lightBase,
    coreColor: BRAND_COLORS.lightSurface,
    baseAlpha: 0.9,
    glowAlpha: 0.32,
    trailAlpha: 0.55,
};

const LIGHT_PALETTE: PaletteConfig = {
    colors: [
        BRAND_COLORS.purple,
        BRAND_COLORS.accent,
        BRAND_COLORS.error,
        BRAND_COLORS.lightPurple,
        BRAND_COLORS.success,
    ],
    trailColor: BRAND_COLORS.purple,
    coreColor: BRAND_COLORS.darkBase,
    baseAlpha: 0.85,
    glowAlpha: 0.22,
    trailAlpha: 0.45,
};

interface Rocket {
    x: number;
    y: number;
    vx: number;
    vy: number;
    targetY: number;
    color: string;
}

interface Spark {
    x: number;
    y: number;
    prevX: number;
    prevY: number;
    vx: number;
    vy: number;
    age: number;
    lifetime: number;
    size: number;
    color: string;
    twinkle: number;
}

const GRAVITY = 135;
const DRAG = 0.985;

function randomBetween(min: number, max: number): number {
    return min + Math.random() * (max - min);
}

function pickPaletteColor(colors: readonly string[]): string {
    const index = Math.floor(Math.random() * colors.length);
    return colors.at(index) ?? BRAND_COLORS.accent;
}

export function createNewYearFireworksRenderer(
    getColorScheme: () => SeasonalColorScheme,
    intensity: SeasonalEffectIntensity = 'full'
): SeasonalCanvasRenderer {
    let width = 0;
    let height = 0;
    let rockets: Rocket[] = [];
    let sparks: Spark[] = [];
    let launchCooldown = 0.35;

    const getPalette = (): PaletteConfig =>
        getColorScheme() === 'dark' ? DARK_PALETTE : LIGHT_PALETTE;

    const isCompactViewport = (): boolean => width < 768;

    const spawnRocket = (): void => {
        if (width <= 0 || height <= 0) return;

        const maxRockets = intensity === 'shared'
            ? (isCompactViewport() ? 1 : 2)
            : (isCompactViewport() ? 2 : 3);
        if (rockets.length >= maxRockets) return;

        const palette = getPalette();
        const marginX = Math.max(40, width * 0.1);
        const startX = randomBetween(marginX, Math.max(marginX + 1, width - marginX));
        const targetY = randomBetween(height * 0.14, height * 0.46);
        const travelY = Math.max(120, height - targetY);
        const speedY = Math.sqrt(2 * GRAVITY * travelY) * randomBetween(0.95, 1.06);

        rockets.push({
            x: startX,
            y: height + 8,
            vx: randomBetween(-28, 28),
            vy: -speedY,
            targetY,
            color: pickPaletteColor(palette.colors),
        });
    };

    const explodeRocket = (rocket: Rocket): void => {
        const palette = getPalette();
        const maxSparks = intensity === 'shared'
            ? (isCompactViewport() ? 60 : 120)
            : (isCompactViewport() ? 90 : 180);
        const burstCount = intensity === 'shared'
            ? (isCompactViewport() ? 18 : 28)
            : (isCompactViewport() ? 24 : 38);
        const available = Math.max(0, maxSparks - sparks.length);
        const count = Math.min(burstCount, available);
        const secondaryColor = pickPaletteColor(palette.colors);

        for (let i = 0; i < count; i += 1) {
            const angle = (Math.PI * 2 * i) / count + randomBetween(-0.14, 0.14);
            const speed = randomBetween(55, isCompactViewport() ? 155 : 210);
            const color = i % 3 === 0 ? secondaryColor : rocket.color;

            sparks.push({
                x: rocket.x,
                y: rocket.y,
                prevX: rocket.x,
                prevY: rocket.y,
                vx: Math.cos(angle) * speed,
                vy: Math.sin(angle) * speed,
                age: 0,
                lifetime: randomBetween(0.95, 1.65),
                size: randomBetween(1.6, 2.8),
                color,
                twinkle: randomBetween(0, Math.PI * 2),
            });
        }
    };

    return {
        resize(nextWidth: number, nextHeight: number) {
            width = nextWidth;
            height = nextHeight;
        },

        reset() {
            rockets = [];
            sparks = [];
            launchCooldown = 0.45;
        },

        update(deltaSeconds: number) {
            if (width <= 0 || height <= 0) return;

            launchCooldown -= deltaSeconds;
            if (launchCooldown <= 0) {
                spawnRocket();
                launchCooldown = isCompactViewport()
                    ? randomBetween(1.1, 2.0)
                    : randomBetween(0.75, 1.5);
            }

            const remainingRockets: Rocket[] = [];
            for (const rocket of rockets) {
                rocket.x += rocket.vx * deltaSeconds;
                rocket.y += rocket.vy * deltaSeconds;
                rocket.vy += GRAVITY * 0.55 * deltaSeconds;

                if (rocket.y <= rocket.targetY || rocket.vy >= -20) {
                    explodeRocket(rocket);
                } else {
                    remainingRockets.push(rocket);
                }
            }
            rockets = remainingRockets;

            const dragFactor = Math.pow(DRAG, deltaSeconds * 60);
            const remainingSparks: Spark[] = [];
            for (const spark of sparks) {
                spark.age += deltaSeconds;
                if (spark.age >= spark.lifetime) continue;

                spark.prevX = spark.x;
                spark.prevY = spark.y;
                spark.vx *= dragFactor;
                spark.vy = spark.vy * dragFactor + GRAVITY * 0.45 * deltaSeconds;
                spark.x += spark.vx * deltaSeconds;
                spark.y += spark.vy * deltaSeconds;
                remainingSparks.push(spark);
            }
            sparks = remainingSparks;
        },

        draw(ctx: CanvasRenderingContext2D) {
            if (width <= 0 || height <= 0) return;

            const palette = getPalette();
            ctx.globalCompositeOperation = 'source-over';
            ctx.lineCap = 'round';

            for (const rocket of rockets) {
                ctx.save();
                ctx.globalAlpha = palette.trailAlpha;
                ctx.strokeStyle = palette.trailColor;
                ctx.lineWidth = 1.6;
                ctx.beginPath();
                ctx.moveTo(rocket.x, rocket.y);
                ctx.lineTo(rocket.x - rocket.vx * 0.045, rocket.y - rocket.vy * 0.045);
                ctx.stroke();

                ctx.globalAlpha = palette.baseAlpha;
                ctx.fillStyle = rocket.color;
                ctx.beginPath();
                ctx.arc(rocket.x, rocket.y, 2.2, 0, Math.PI * 2);
                ctx.fill();
                ctx.restore();
            }

            for (const spark of sparks) {
                const progress = spark.age / spark.lifetime;
                const fade = Math.max(0, 1 - progress * progress);
                const shimmer = 0.78 + 0.22 * Math.sin(spark.age * 16 + spark.twinkle);
                const alpha = fade * shimmer * palette.baseAlpha;

                ctx.save();
                ctx.globalAlpha = alpha * 0.65;
                ctx.strokeStyle = spark.color;
                ctx.lineWidth = Math.max(1, spark.size * 0.7);
                ctx.beginPath();
                ctx.moveTo(spark.prevX, spark.prevY);
                ctx.lineTo(spark.x, spark.y);
                ctx.stroke();

                ctx.globalAlpha = fade * palette.glowAlpha;
                ctx.fillStyle = spark.color;
                ctx.beginPath();
                ctx.arc(spark.x, spark.y, spark.size * 2.1, 0, Math.PI * 2);
                ctx.fill();

                ctx.globalAlpha = alpha;
                ctx.fillStyle = spark.color;
                ctx.beginPath();
                ctx.arc(spark.x, spark.y, spark.size, 0, Math.PI * 2);
                ctx.fill();

                if (progress < 0.35) {
                    ctx.globalAlpha = alpha * 0.5;
                    ctx.fillStyle = palette.coreColor;
                    ctx.beginPath();
                    ctx.arc(spark.x, spark.y, spark.size * 0.45, 0, Math.PI * 2);
                    ctx.fill();
                }
                ctx.restore();
            }
        },
    };
}
