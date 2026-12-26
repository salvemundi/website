export interface ActivitySignupCountStats {
    eventSignupCounts?: Record<number, number> | null;
    pubCrawlTicketCounts?: Record<number, number> | null;
    tripSignupCounts?: Record<number, number> | null;
}

function getNumericRecordValue(
    record: Record<number, number> | null | undefined,
    key: number
): number | undefined {
    if (!record || typeof record !== 'object') {
        return undefined;
    }
    const match = Object.entries(record).find(([entryKey]) => Number(entryKey) === key);
    return match ? match[1] : undefined;
}

export function resolveActivitySignupCount(
    activityId: number | string,
    stats: ActivitySignupCountStats | null | undefined,
    existingCount?: number | null
): number | undefined {
    const idStr = String(activityId);
    if (idStr.startsWith('kroeg-')) {
        const pubCrawlId = Number(idStr.slice('kroeg-'.length));
        if (Number.isFinite(pubCrawlId)) {
            return getNumericRecordValue(stats?.pubCrawlTicketCounts, pubCrawlId) ?? 0;
        }
    }

    if (idStr.startsWith('trip-')) {
        const tripId = Number(idStr.slice('trip-'.length));
        if (Number.isInteger(tripId) && tripId > 0) {
            return getNumericRecordValue(stats?.tripSignupCounts, tripId) ?? 0;
        }
    }

    const numericId = Number(activityId);
    if (Number.isInteger(numericId) && numericId > 0) {
        const fromStats = getNumericRecordValue(stats?.eventSignupCounts, numericId);
        if (fromStats !== undefined) {
            return fromStats;
        }
        return existingCount ?? 0;
    }

    return existingCount ?? undefined;
}
