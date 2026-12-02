import { amsterdamToUTC, toLocalISOString } from '@/lib/utils/date-utils';

const TIMEZONE = 'Europe/Amsterdam';

export const toDate = (d: string | Date | number): Date => {
    if (d instanceof Date) return d;
    if (typeof d === 'number') return new Date(d);
    if (typeof d === 'string') {
        const trimmed = d.trim();
        // Check if string contains date & time without timezone offset (e.g. "2026-10-27 19:00:00" or "2026-10-27T19:00:00")
        if (
            (trimmed.includes(' ') || trimmed.includes('T')) &&
            !trimmed.endsWith('Z') &&
            !trimmed.slice(10).includes('+') &&
            !trimmed.slice(10).includes('-')
        ) {
            return new Date(`${trimmed.replace(' ', 'T')}Z`);
        }
        return new Date(trimmed);
    }
    return new Date(d);
};

export function toLocalInputValue(date: string | Date | number | undefined | null): string {
    if (!date) return '';
    const d = toDate(date);
    if (isNaN(d.getTime())) return '';
    const offset = d.getTimezoneOffset() * 60000;
    return new Date(d.getTime() - offset).toISOString().slice(0, 16);
}

export function formatDate(
    date: string | Date | number | undefined | null,
    formatStr: string = 'dd-MM-yyyy',
    fallback: string = 'Datum volgt'
): string {
    if (!date) return fallback;
    const d = toDate(date);
    if (isNaN(d.getTime())) return fallback;

    switch (formatStr) {
        case 'dd-MM-yyyy':
            return new Intl.DateTimeFormat('nl-NL', { timeZone: TIMEZONE, day: '2-digit', month: '2-digit', year: 'numeric' }).format(d);
        case 'EEEE d MMMM':
            return new Intl.DateTimeFormat('nl-NL', { timeZone: TIMEZONE, weekday: 'long', day: 'numeric', month: 'long' }).format(d);
        case 'EEE d MMM':
            return new Intl.DateTimeFormat('nl-NL', { timeZone: TIMEZONE, weekday: 'short', day: 'numeric', month: 'short' }).format(d);
        case 'EEE':
            return new Intl.DateTimeFormat('nl-NL', { timeZone: TIMEZONE, weekday: 'short' }).format(d);
        case 'd MMM':
            return new Intl.DateTimeFormat('nl-NL', { timeZone: TIMEZONE, day: 'numeric', month: 'short' }).format(d);
        case 'd MMMM yyyy':
            return new Intl.DateTimeFormat('nl-NL', { timeZone: TIMEZONE, day: 'numeric', month: 'long', year: 'numeric' }).format(d);
        case 'd MMM yyyy':
            return new Intl.DateTimeFormat('nl-NL', { timeZone: TIMEZONE, day: 'numeric', month: 'short', year: 'numeric' }).format(d);
        case 'yyyy-MM-dd':
            return new Intl.DateTimeFormat('en-CA', { timeZone: TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
        case 'dd-MM-yyyy HH:mm': {
            const formatter = new Intl.DateTimeFormat('nl-NL', {
                timeZone: TIMEZONE,
                year: 'numeric',
                month: '2-digit',
                day: '2-digit',
                hour: '2-digit',
                minute: '2-digit',
                hour12: false
            });
            const parts = formatter.formatToParts(d);
            const partMap = Object.fromEntries(parts.map(p => [p.type, p.value]));
            return `${partMap.day}-${partMap.month}-${partMap.year} ${partMap.hour}:${partMap.minute}`;
        }
        case 'd MMMM yyyy HH:mm':
            return new Intl.DateTimeFormat('nl-NL', {
                timeZone: TIMEZONE,
                day: 'numeric',
                month: 'long',
                year: 'numeric',
                hour: '2-digit',
                minute: '2-digit'
            }).format(d);
        default:
            return new Intl.DateTimeFormat('nl-NL', { timeZone: TIMEZONE }).format(d);
    }
}

export function startOfDay(date: Date): Date {
    const d = new Date(date);
    d.setHours(0, 0, 0, 0);
    return d;
}

export function endOfDay(date: Date): Date {
    const d = new Date(date);
    d.setHours(23, 59, 59, 999);
    return d;
}

export function isBefore(date: Date, compare: Date): boolean {
    return date.getTime() < compare.getTime();
}

export function isSameDay(date1: Date, date2: Date): boolean {
    return date1.getFullYear() === date2.getFullYear() &&
        date1.getMonth() === date2.getMonth() &&
        date1.getDate() === date2.getDate();
}

export function differenceInYears(dateLeft: Date, dateRight: Date): number {
    let age = dateLeft.getFullYear() - dateRight.getFullYear();
    const m = dateLeft.getMonth() - dateRight.getMonth();
    if (m < 0 || (m === 0 && dateLeft.getDate() < dateRight.getDate())) {
        age--;
    }
    return age;
}

export function addMonths(date: Date, months: number): Date {
    const d = new Date(date);
    d.setMonth(d.getMonth() + months);
    return d;
}

export function subMonths(date: Date, months: number): Date {
    const d = new Date(date);
    d.setMonth(d.getMonth() - months);
    return d;
}

export function formatDateRange(start: string | Date | number | undefined | null, end: string | Date | number | undefined | null, formatStr: string = 'dd-MM-yyyy'): string {
    if (!start) return 'Datum volgt';
    const startFormatted = formatDate(start, formatStr);
    if (!end) return startFormatted;
    const endFormatted = formatDate(end, formatStr);
    return startFormatted === endFormatted ? startFormatted : `${startFormatted} t/m ${endFormatted}`;
}

export interface ActivityDateFields {
    event_date: string;
    event_date_end?: string | null;
    event_time?: string | null;
    event_time_end?: string | null;
}

const DEFAULT_EVENT_DURATION_MS = 2 * 60 * 60 * 1000;

function parseTimeParts(timeStr?: string | null): { hours: string; minutes: string } | null {
    if (!timeStr) return null;
    const match = timeStr.trim().match(/^(\d{1,2}):(\d{2})/);
    if (!match) return null;
    const hours = Number(match[1]);
    const minutes = Number(match[2]);
    if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null;
    return {
        hours: String(hours).padStart(2, '0'),
        minutes: String(minutes).padStart(2, '0'),
    };
}

function amsterdamDateTimeToDate(datePart: string, hours: string, minutes: string): Date | null {
    const utcIso = amsterdamToUTC(`${datePart}T${hours}:${minutes}`);
    if (!utcIso) return null;
    const parsed = new Date(utcIso);
    return isNaN(parsed.getTime()) ? null : parsed;
}

function hasTimezoneOffset(dateStr: string): boolean {
    return dateStr.endsWith('Z') || dateStr.slice(10).includes('+') || dateStr.slice(10).includes('-');
}

function resolveExplicitEventDate(trimmed: string, datePart: string, timeStr?: string | null): Date | null {
    const explicitTime = parseTimeParts(timeStr);
    if (explicitTime) {
        return amsterdamDateTimeToDate(datePart, explicitTime.hours, explicitTime.minutes);
    }

    if (!trimmed.includes('T') && !trimmed.includes(' ')) return null;

    if (hasTimezoneOffset(trimmed)) {
        const parsed = new Date(trimmed);
        const localIso = !isNaN(parsed.getTime()) ? toLocalISOString(parsed, true) : null;
        return localIso && localIso.slice(11, 16) !== '00:00' ? parsed : null;
    }

    const embeddedMatch = trimmed.match(/[T ](\d{1,2}):(\d{2})/);
    const embeddedTime = embeddedMatch ? parseTimeParts(`${embeddedMatch[1]}:${embeddedMatch[2]}`) : null;
    if (embeddedTime && (embeddedTime.hours !== '00' || embeddedTime.minutes !== '00')) {
        return amsterdamDateTimeToDate(datePart, embeddedTime.hours, embeddedTime.minutes);
    }

    return null;
}

export function isEventPast(dateStr?: string, timeStr?: string | null, isEndTime: boolean = false, now: Date = new Date()): boolean {
    if (!dateStr) return false;
    try {
        const trimmed = dateStr.trim();
        const dateMatch = trimmed.match(/^(\d{4}-\d{2}-\d{2})/);

        if (dateMatch) {
            const datePart = dateMatch[1];
            const eventDate = resolveExplicitEventDate(trimmed, datePart, timeStr);
            if (eventDate) {
                const cutoffMs = isEndTime ? eventDate.getTime() : eventDate.getTime() + DEFAULT_EVENT_DURATION_MS;
                return cutoffMs < now.getTime();
            }

            const endOfAmsterdamDay = amsterdamDateTimeToDate(datePart, '23', '59');
            if (endOfAmsterdamDay) {
                return endOfAmsterdamDay.getTime() + 59_999 < now.getTime();
            }
        }

        return endOfDay(new Date(trimmed)) < now;
    } catch { return false; }
}

export function isActivityPast(activity: ActivityDateFields, now: Date = new Date()): boolean {
    const startDay = activity.event_date.slice(0, 10);
    const endDay = activity.event_date_end?.slice(0, 10);
    const isMultiDay = Boolean(endDay && startDay && endDay !== startDay);

    return isEventPast(
        activity.event_date_end || activity.event_date,
        isMultiDay ? activity.event_time_end : (activity.event_time_end || activity.event_time),
        Boolean(activity.event_time_end),
        now
    );
}

export function getActivityStartTimestamp(activity: ActivityDateFields): number {
    if (!activity.event_date) return Number.MAX_SAFE_INTEGER;
    const trimmed = activity.event_date.trim();
    const dateMatch = trimmed.match(/^(\d{4}-\d{2}-\d{2})/);

    if (dateMatch) {
        const datePart = dateMatch[1];
        const eventDate = resolveExplicitEventDate(trimmed, datePart, activity.event_time);
        if (eventDate) return eventDate.getTime();

        if (hasTimezoneOffset(trimmed)) {
            const parsed = new Date(trimmed).getTime();
            if (!isNaN(parsed)) return parsed;
        }

        const startOfAmsterdamDay = amsterdamDateTimeToDate(datePart, '00', '00');
        if (startOfAmsterdamDay) return startOfAmsterdamDay.getTime();
    }

    const fallback = new Date(trimmed).getTime();
    return isNaN(fallback) ? Number.MAX_SAFE_INTEGER : fallback;
}

export function isDeadlinePassed(deadline?: string | Date | null, now: Date = new Date()): boolean {
    if (!deadline) return false;
    try {
        if (typeof deadline === 'string') {
            const trimmed = deadline.trim();
            if (!trimmed) return false;

            if (trimmed.length <= 10 && !trimmed.includes('T') && !trimmed.includes(' ')) {
                const parts = trimmed.split('-').map(Number);
                if (parts.length === 3 && !parts.some(isNaN)) {
                    const [year, month, day] = parts;
                    const d = new Date(year, month - 1, day, 23, 59, 59, 999);
                    return d.getTime() < now.getTime();
                }
                return endOfDay(new Date(trimmed)).getTime() < now.getTime();
            }

            const d = new Date(trimmed);
            if (isNaN(d.getTime())) return false;
            return d.getTime() < now.getTime();
        }

        const d = new Date(deadline);
        if (isNaN(d.getTime())) return false;
        return d.getTime() < now.getTime();
    } catch {
        return false;
    }
}

export function isEventOnDay(
    event: { event_date: string | Date; event_date_end?: string | Date | null },
    day: Date
): boolean {
    const start = toDate(event.event_date);
    if (isNaN(start.getTime())) return false;
    const end = event.event_date_end ? toDate(event.event_date_end) : start;
    const validEnd = isNaN(end.getTime()) ? start : end;

    const d = new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime();
    const s = new Date(start.getFullYear(), start.getMonth(), start.getDate()).getTime();
    const e = new Date(validEnd.getFullYear(), validEnd.getMonth(), validEnd.getDate()).getTime();

    return d >= s && d <= e;
}
