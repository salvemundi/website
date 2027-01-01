import { NextResponse } from 'next/server';
import { amsterdamToUTC } from './date-utils';

/** RFC 5545 §3.1: UTF-8-bytes per regel, zonder regeleinde maar met de spatie van een vervolgregel. */
const MAX_LINE_BYTES = 75;

export interface IcsEvent {
    uid: string;
    title: string;
    description?: string | null;
    location?: string | null;
    date: string;
    /** Zonder starttijd wordt het een hele-dag-item (eventueel over meerdere dagen via `endDate`). */
    timeStart: string | null;
    timeEnd?: string | null;
    /** Laatste dag (YYYY-MM-DD) voor items die over meerdere dagen lopen; standaard gelijk aan `date`. */
    endDate?: string | null;
}

function toUtcStamp(date: string, time: string): string | null {
    const hhmm = time.slice(0, 5);
    const utc = amsterdamToUTC(`${date}T${hhmm}`);
    if (!utc) return null;
    return utc.replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

function addOneDay(date: string): string {
    const dt = new Date(`${date}T00:00:00Z`);
    dt.setUTCDate(dt.getUTCDate() + 1);
    return dt.toISOString().slice(0, 10);
}

function escapeIcsText(value: string): string {
    return value
        .replace(/\r\n/g, '\n')
        .replace(/\r/g, '\n')
        .replace(/\\/g, '\\\\')
        .replace(/;/g, '\\;')
        .replace(/,/g, '\\,')
        .replace(/\n/g, '\\n');
}

function foldLine(line: string): string {
    let folded = '';
    let lineBytes = 0;
    for (const char of line) {
        const charBytes = Buffer.byteLength(char, 'utf8');
        if (lineBytes + charBytes > MAX_LINE_BYTES) {
            folded += '\r\n ';
            lineBytes = 1;
        }
        folded += char;
        lineBytes += charBytes;
    }
    return folded;
}

function buildIcsCalendar(events: IcsEvent[], calendarName: string): string {
    const now = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');

    const lines: string[] = [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        `PRODID:-//Salve Mundi//${escapeIcsText(calendarName)}//NL`,
        'CALSCALE:GREGORIAN',
        'METHOD:PUBLISH',
        `X-WR-CALNAME:${escapeIcsText(calendarName)}`,
        'X-WR-TIMEZONE:Europe/Amsterdam',
        'REFRESH-INTERVAL;VALUE=DURATION:PT1H',
        'X-PUBLISHED-TTL:PT1H'
    ];

    for (const event of events) {
        const lastDate = event.endDate && event.endDate > event.date ? event.endDate : event.date;
        let startLine: string;
        let endLine: string | null;
        if (!event.timeStart) {
            startLine = `DTSTART;VALUE=DATE:${event.date.replace(/-/g, '')}`;
            endLine = `DTEND;VALUE=DATE:${addOneDay(lastDate).replace(/-/g, '')}`;
        } else {
            const dtStart = toUtcStamp(event.date, event.timeStart);
            if (!dtStart) continue;
            const endDate = lastDate !== event.date
                ? lastDate
                : event.timeEnd && event.timeEnd.slice(0, 5) <= event.timeStart.slice(0, 5)
                    ? addOneDay(event.date)
                    : event.date;
            const dtEnd = event.timeEnd
                ? toUtcStamp(endDate, event.timeEnd)
                : lastDate !== event.date
                    ? toUtcStamp(addOneDay(lastDate), '00:00')
                    : null;
            startLine = `DTSTART:${dtStart}`;
            endLine = dtEnd ? `DTEND:${dtEnd}` : null;
        }

        lines.push('BEGIN:VEVENT');
        lines.push(`UID:${event.uid}@salvemundi.nl`);
        lines.push(`DTSTAMP:${now}`);
        lines.push(startLine);
        if (endLine) lines.push(endLine);
        lines.push(foldLine(`SUMMARY:${escapeIcsText(event.title)}`));
        if (event.description) lines.push(foldLine(`DESCRIPTION:${escapeIcsText(event.description)}`));
        if (event.location) lines.push(foldLine(`LOCATION:${escapeIcsText(event.location)}`));
        lines.push('END:VEVENT');
    }

    lines.push('END:VCALENDAR');
    return lines.join('\r\n') + '\r\n';
}

interface BuildIcsResponseOptions {
    filename: string;
    cacheControl?: 'private' | 'public';
    download?: boolean;
}

export function buildIcsResponse(
    events: IcsEvent[],
    calendarName: string,
    { filename, cacheControl = 'public', download = false }: BuildIcsResponseOptions,
): NextResponse {
    const ics = buildIcsCalendar(events, calendarName);

    const headers: Record<string, string> = {
        'Content-Type': 'text/calendar; charset=utf-8',
        'Cache-Control': cacheControl === 'private'
            ? 'private, no-cache, no-store, must-revalidate'
            : 'public, max-age=300',
    };

    if (download) {
        headers['Content-Disposition'] = `attachment; filename="${filename}"`;
    }

    return new NextResponse(ics, { status: 200, headers });
}
