import { BRAND_COLORS } from '@/lib/config/theme';
import type {
    SeasonalCanvasRenderer,
    SeasonalColorScheme,
    SeasonalEffectIntensity,
} from './types';

interface ConfettiPalette {
    readonly colors: readonly string[];
    readonly baseAlpha: number;
}

const DARK_PALETTE: ConfettiPalette = {
    colors: [
        BRAND_COLORS.accent,
        BRAND_COLORS.lightPurple,
        BRAND_COLORS.lightBase,
        BRAND_COLORS.error,
        BRAND_COLORS.success,
    ],
    baseAlpha: 0.88,
};

const LIGHT_PALETTE: ConfettiPalette = {
    colors: [
        BRAND_COLORS.purple,
        BRAND_COLORS.accent,
        BRAND_COLORS.error,
        BRAND_COLORS.lightPurple,
        BRAND_COLORS.success,
    ],
    baseAlpha: 0.82,
};

interface ConfettiPiece {
    x: number;
    y: number;
    vx: number;
    vy: number;
    width: number;
    height: number;
    rotation: number;
    rotationSpeed: number;
    swayPhase: number;
    swaySpeed: number;
    swayAmplitude: number;
    tiltPhase: number;
    tiltSpeed: number;
    shape: 'ribbon' | 'dot';
    color: string;
}

function randomBetween(min: number, max: number): number {
    return min + Math.random() * (max - min);
}

function pickPaletteColor(colors: readonly string[]): string {
    const index = Math.floor(Math.random() * colors.length);
    return colors.at(index) ?? BRAND_COLORS.accent;
}

export function createBirthdayConfettiRenderer(
    getColorScheme: () => SeasonalColorScheme,
    intensity: SeasonalEffectIntensity = 'full'
): SeasonalCanvasRenderer {
    let width = 0;
    let height = 0;
    let pieces: ConfettiPiece[] = [];

    const getPalette = (): ConfettiPalette =>
        getColorScheme() === 'dark' ? DARK_PALETTE : LIGHT_PALETTE;

    const getTargetCount = (): number => {
        const isCompact = width < 768;
        if (intensity === 'shared') {
            return isCompact ? 20 : 38;
        }
        return isCompact ? 32 : 62;
    };

    const spawnPiece = (randomVerticalPosition: boolean): ConfettiPiece => {
        const palette = getPalette();
        const shape = Math.random() < 0.22 ? 'dot' : 'ribbon';
        return {
            x: randomBetween(0, Math.max(1, width)),
            y: randomVerticalPosition
                ? randomBetween(-height * 0.2, height)
                : randomBetween(-60, -10),
            vx: randomBetween(-14, 14),
            vy: randomBetween(42, 86),
            width: shape === 'dot' ? randomBetween(3.5, 5.5) : randomBetween(6, 10),
            height: shape === 'dot' ? randomBetween(3.5, 5.5) : randomBetween(3.5, 6),
            rotation: randomBetween(0, Math.PI * 2),
            rotationSpeed: randomBetween(-2.6, 2.6),
            swayPhase: randomBetween(0, Math.PI * 2),
            swaySpeed: randomBetween(1.4, 2.8),
            swayAmplitude: randomBetween(14, 34),
            tiltPhase: randomBetween(0, Math.PI * 2),
            tiltSpeed: randomBetween(3.0, 6.0),
            shape,
            color: pickPaletteColor(palette.colors),
        };
    };

    const ensurePopulation = (scatterVertically: boolean): void => {
        if (width <= 0 || height <= 0) return;
        const target = getTargetCount();
        while (pieces.length < target) {
            pieces.push(spawnPiece(scatterVertically));
        }
        if (pieces.length > target) {
            pieces = pieces.slice(0, target);
        }
    };

    return {
        resize(nextWidth: number, nextHeight: number) {
            width = nextWidth;
            height = nextHeight;
            ensurePopulation(pieces.length === 0);
        },

        reset() {
            pieces = [];
            ensurePopulation(true);
        },

        update(deltaSeconds: number) {
            if (width <= 0 || height <= 0) return;
            ensurePopulation(false);

            for (let i = 0; i < pieces.length; i += 1) {
                const piece = pieces.at(i);
                if (!piece) continue;

                piece.swayPhase += piece.swaySpeed * deltaSeconds;
                piece.tiltPhase += piece.tiltSpeed * deltaSeconds;
                piece.rotation += piece.rotationSpeed * deltaSeconds;
                piece.x += (piece.vx + Math.sin(piece.swayPhase) * piece.swayAmplitude) * deltaSeconds;
                piece.y += piece.vy * deltaSeconds;

                if (piece.y > height + 24) {
                    const respawned = spawnPiece(false);
                    pieces.splice(i, 1, respawned);
                } else if (piece.x < -24) {
                    piece.x = width + 20;
                } else if (piece.x > width + 24) {
                    piece.x = -20;
                }
            }
        },

        draw(ctx: CanvasRenderingContext2D) {
            if (width <= 0 || height <= 0) return;

            const palette = getPalette();
            ctx.globalCompositeOperation = 'source-over';

            for (const piece of pieces) {
                const edgeFade = piece.y < 0 ? 0 : Math.min(1, (height + 12 - piece.y) / 90);
                if (edgeFade <= 0) continue;

                const tiltScale = 0.35 + 0.65 * Math.abs(Math.cos(piece.tiltPhase));

                ctx.save();
                ctx.translate(piece.x, piece.y);
                ctx.rotate(piece.rotation);
                ctx.globalAlpha = palette.baseAlpha * edgeFade;
                ctx.fillStyle = piece.color;

                if (piece.shape === 'dot') {
                    ctx.beginPath();
                    ctx.arc(0, 0, piece.width * 0.5, 0, Math.PI * 2);
                    ctx.fill();
                } else {
                    const scaledHeight = Math.max(1.5, piece.height * tiltScale);
                    ctx.fillRect(
                        -piece.width * 0.5,
                        -scaledHeight * 0.5,
                        piece.width,
                        scaledHeight
                    );
                }
                ctx.restore();
            }
        },
    };
}
