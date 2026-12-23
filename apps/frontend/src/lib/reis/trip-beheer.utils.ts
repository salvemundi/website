import type { Trip, TripSignup } from '@salvemundi/validations';
import { toISODate } from '@/lib/utils/date-utils';

export interface BeheerTripSummary {
    id: number;
    name: string | null;
    start_date?: string | null;
    end_date?: string | null;
    status?: string | null;
}

export interface StatusBadgeInfo {
    label: string;
    color: string;
}

export const TRIP_SIGNUP_STATUS_OPTIONS = [
    { value: 'registered', label: 'Geregistreerd', color: 'brand' },
    { value: 'confirmed', label: 'Bevestigd', color: 'success' },
    { value: 'waitlist', label: 'Wachtlijst', color: 'accent' },
    { value: 'cancelled', label: 'Geannuleerd', color: 'error' },
] as const;

export const STATUSES_RELEASING_GROUPING = new Set<string>(['cancelled', 'waitlist']);

export function getPaymentStatus(
    signup: Pick<TripSignup, 'deposit_paid' | 'full_payment_paid'>
): StatusBadgeInfo {
    if (signup.full_payment_paid) {
        return { label: 'Volledig betaald', color: 'success' };
    }
    if (signup.deposit_paid) {
        return { label: 'Aanbetaling voldaan', color: 'accent' };
    }
    return { label: 'Nog geen betaling', color: 'error' };
}

export function getStatusBadge(status: string): StatusBadgeInfo {
    const found = TRIP_SIGNUP_STATUS_OPTIONS.find((item) => item.value === status);
    return found ? { label: found.label, color: found.color } : { label: status, color: 'dimmed' };
}

function extractIsoDay(value: string | null | undefined): string | null {
    if (!value) return null;
    const match = /^(\d{4}-\d{2}-\d{2})/.exec(value.trim());
    return match ? match[1] : toISODate(value) || null;
}

export function isTripArchived(trip: BeheerTripSummary, now: Date = new Date()): boolean {
    if (trip.status === 'archived') {
        return true;
    }

    const referenceDate = extractIsoDay(trip.end_date) ?? extractIsoDay(trip.start_date);
    if (!referenceDate) {
        return false;
    }

    const todayIso = toISODate(now);
    return Boolean(todayIso && referenceDate < todayIso);
}

export interface PartitionedBeheerTrips<T extends BeheerTripSummary> {
    activeTrips: T[];
    archivedTrips: T[];
    defaultTrip: T | null;
}

function compareStartDateAsc(a: BeheerTripSummary, b: BeheerTripSummary): number {
    const da = extractIsoDay(a.start_date);
    const db = extractIsoDay(b.start_date);
    if (da && db) {
        if (da !== db) return da.localeCompare(db);
    } else if (da) {
        return -1;
    } else if (db) {
        return 1;
    }
    return b.id - a.id;
}

function compareStartDateDesc(a: BeheerTripSummary, b: BeheerTripSummary): number {
    const da = extractIsoDay(a.start_date);
    const db = extractIsoDay(b.start_date);
    if (da && db) {
        if (da !== db) return db.localeCompare(da);
    } else if (da) {
        return -1;
    } else if (db) {
        return 1;
    }
    return b.id - a.id;
}

export function partitionBeheerTrips<T extends BeheerTripSummary>(
    trips: readonly T[],
    now: Date = new Date()
): PartitionedBeheerTrips<T> {
    const activeTrips: T[] = [];
    const archivedTrips: T[] = [];

    for (const trip of trips) {
        if (isTripArchived(trip, now)) {
            archivedTrips.push(trip);
        } else {
            activeTrips.push(trip);
        }
    }

    activeTrips.sort(compareStartDateAsc);
    archivedTrips.sort(compareStartDateDesc);

    return {
        activeTrips,
        archivedTrips,
        defaultTrip: activeTrips.at(0) ?? archivedTrips.at(0) ?? null,
    };
}

export interface ResolvedBeheerTrip<T extends BeheerTripSummary> extends PartitionedBeheerTrips<T> {
    selectedTrip: T | null;
    isArchived: boolean;
    notFound: boolean;
}

export function resolveSelectedBeheerTrip<T extends BeheerTripSummary>(
    trips: readonly T[],
    tripIdParam?: string | null,
    now: Date = new Date()
): ResolvedBeheerTrip<T> {
    const partitioned = partitionBeheerTrips(trips, now);

    if (trips.length === 0) {
        return {
            ...partitioned,
            selectedTrip: null,
            isArchived: false,
            notFound: false,
        };
    }

    if (tripIdParam !== undefined && tripIdParam !== null && tripIdParam !== '') {
        const parsedId = Number(tripIdParam);
        if (!Number.isInteger(parsedId) || parsedId <= 0) {
            return {
                ...partitioned,
                selectedTrip: null,
                isArchived: false,
                notFound: true,
            };
        }

        const matched = trips.find((t) => t.id === parsedId) ?? null;
        if (!matched) {
            return {
                ...partitioned,
                selectedTrip: null,
                isArchived: false,
                notFound: true,
            };
        }

        return {
            ...partitioned,
            selectedTrip: matched,
            isArchived: isTripArchived(matched, now),
            notFound: false,
        };
    }

    const selected = partitioned.defaultTrip;
    return {
        ...partitioned,
        selectedTrip: selected,
        isArchived: selected ? isTripArchived(selected, now) : false,
        notFound: false,
    };
}

export function buildBeheerReisHref(path: string, tripId?: number | null): string {
    if (!tripId || !Number.isInteger(tripId) || tripId <= 0) {
        return path;
    }
    const separator = path.includes('?') ? '&' : '?';
    return `${path}${separator}tripId=${tripId}`;
}

export type FormBooleanMap = Readonly<Record<string, FormDataEntryValue | boolean | null | undefined>>;

export function parseOptionalFormBoolean(
    rawData: FormBooleanMap,
    key: string
): boolean | undefined {
    const entry = Object.entries(rawData).find(([entryKey]) => entryKey === key);
    if (!entry) return undefined;

    const value = entry[1];
    if (typeof value === 'boolean') return value;
    if (typeof value === 'string') {
        const normalized = value.trim().toLowerCase();
        if (normalized === 'on' || normalized === 'true' || normalized === '1') return true;
        if (normalized === 'off' || normalized === 'false' || normalized === '0' || normalized === '') {
            return false;
        }
    }
    return undefined;
}

export function parseRequiredFormBoolean(
    rawData: FormBooleanMap,
    key: string,
    defaultValue = false
): boolean {
    const parsed = parseOptionalFormBoolean(rawData, key);
    return parsed === undefined ? defaultValue : parsed;
}

export function shouldConfirmStatusChange(
    currentStatus: string,
    nextStatus: string
): boolean {
    return currentStatus !== nextStatus && STATUSES_RELEASING_GROUPING.has(nextStatus);
}

export function getStatusChangeConfirmMessage(nextStatus: string): string {
    const label = getStatusBadge(nextStatus).label.toLowerCase();
    return `Weet je zeker dat je de status wilt wijzigen naar "${label}"? Eventuele kamer- en busindeling van deze deelnemer wordt direct vrijgegeven.`;
}

export type BeheerTripLike = Pick<Trip, 'id' | 'name' | 'start_date' | 'end_date' | 'status'>;
