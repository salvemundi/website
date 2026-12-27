export type SeasonalColorScheme = 'dark' | 'light';

export type SeasonalEffectIntensity = 'full' | 'shared';

export interface SeasonalCanvasRenderer {
    resize: (width: number, height: number) => void;
    update: (deltaSeconds: number) => void;
    draw: (ctx: CanvasRenderingContext2D) => void;
    reset: () => void;
}

export type SeasonalRendererFactory = (
    getColorScheme: () => SeasonalColorScheme,
    intensity: SeasonalEffectIntensity
) => SeasonalCanvasRenderer;
