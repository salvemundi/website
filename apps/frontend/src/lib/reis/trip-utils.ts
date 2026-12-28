import type { schema } from '@salvemundi/db';

export type ActivityOption = NonNullable<typeof schema.trip_activities.$inferSelect.options>[number];

export function mapActivityOptionIdToName(optId: string, metaOptions: ActivityOption[]): string {
    if (!Array.isArray(metaOptions)) return optId;

    const exactMatch = metaOptions.find((m: ActivityOption) => m.id === optId);
    if (exactMatch?.name) return exactMatch.name;

    if (typeof optId === 'string' && optId.startsWith('opt-')) {
        const indexStr = optId.split('-')[1];
        const index = parseInt(indexStr, 10);

        if (!isNaN(index) && index >= 0 && index < metaOptions.length) {
            const option = metaOptions.find((_, i) => i === index);
            return option?.name || optId;
        }
    }

    const nameMatch = metaOptions.find((m: ActivityOption) => m.name === optId);
    if (nameMatch?.name) return nameMatch.name;

    return optId;
}

export function parseActivityOptions(options: unknown): ActivityOption[] {
    if (!options) return [];
    if (Array.isArray(options)) return options as ActivityOption[];
    if (typeof options === 'string') {
        try {
            const parsed = JSON.parse(options) as unknown;
            return Array.isArray(parsed) ? (parsed as ActivityOption[]) : [];
        } catch {
            return [];
        }
    }
    return [];
}

function extractTrueOptions(obj: object): Record<string, boolean> {
    const result: Record<string, boolean> = {};
    for (const [key, value] of Object.entries(obj)) {
        if (value === true) {
            Object.defineProperty(result, key, {
                value: true,
                enumerable: true,
                writable: true,
                configurable: true,
            });
        }
    }
    return result;
}

export function parseSelectedOptions(selected: unknown): Record<string, boolean> {
    if (!selected) return {};
    if (typeof selected === 'object' && !Array.isArray(selected)) {
        return extractTrueOptions(selected);
    }
    if (typeof selected === 'string') {
        try {
            const parsed: unknown = JSON.parse(selected);
            if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
                return extractTrueOptions(parsed);
            }
            return {};
        } catch {
            return {};
        }
    }
    return {};
}