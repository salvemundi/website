import 'server-only';

import { db, schema } from '@salvemundi/db';
import { and, asc, desc, eq, gte, inArray, isNotNull, lt, sql } from 'drizzle-orm';
import { safeConsoleError } from '@/shared/lib/logger';
import { hhmm, periodsOverlap } from '@/shared/lib/camera-period';
import { COMMITTEES } from '@salvemundi/validations/permissions';
import type {
    CameraBeheerLoan,
    CameraEventOption,
    CameraPhotoStatus,
    CameraPhotographerOption,
    CameraBeheerRequest,
    CameraRequestStatus,
    CameraScheduleEventOption,
} from '@salvemundi/validations';

const fullName = (first?: string | null, last?: string | null): string =>
    `${first ?? ''} ${last ?? ''}`.trim() || 'Onbekend';

export interface CameraTeamMember extends CameraPhotographerOption {
    email: string | null;
}

/** Centrale query voor alle leden van de Azure-teamgroep Camera (`COMMITTEES.CAMERA`). */
export async function getCameraPhotographersDb(): Promise<CameraTeamMember[]> {
    try {
        const rows = await db
            .select({
                id: schema.directus_users.id,
                first_name: schema.directus_users.first_name,
                last_name: schema.directus_users.last_name,
                email: schema.directus_users.email,
            })
            .from(schema.committee_members)
            .innerJoin(schema.committees, eq(schema.committee_members.committee_id, schema.committees.id))
            .innerJoin(schema.directus_users, eq(schema.committee_members.user_id, schema.directus_users.id))
            .where(eq(schema.committees.azure_group_id, COMMITTEES.CAMERA))
            .orderBy(asc(schema.directus_users.first_name), asc(schema.directus_users.last_name));

        return rows.map((r) => ({
            id: r.id,
            name: fullName(r.first_name, r.last_name),
            email: r.email,
        }));
    } catch (error) {
        safeConsoleError('[beheer-camera.queries.ts][getCameraPhotographersDb] Error:', error);
        throw error;
    }
}

/** Controleert of een gebruiker lid is van de Azure-teamgroep Camera en geeft diens naam terug. */
export async function getCameraTeamMemberByUserIdDb(userId: string): Promise<CameraPhotographerOption | null> {
    try {
        const rows = await db
            .select({
                id: schema.directus_users.id,
                first_name: schema.directus_users.first_name,
                last_name: schema.directus_users.last_name,
            })
            .from(schema.committee_members)
            .innerJoin(schema.committees, eq(schema.committee_members.committee_id, schema.committees.id))
            .innerJoin(schema.directus_users, eq(schema.committee_members.user_id, schema.directus_users.id))
            .where(and(eq(schema.committees.azure_group_id, COMMITTEES.CAMERA), eq(schema.directus_users.id, userId)))
            .limit(1);

        if (rows.length === 0) return null;
        return {
            id: rows[0].id,
            name: fullName(rows[0].first_name, rows[0].last_name),
        };
    } catch (error) {
        safeConsoleError('[beheer-camera.queries.ts][getCameraTeamMemberByUserIdDb] Error:', error);
        throw error;
    }
}

/** Aankomende activiteiten (incl. concept/gepland) voor camera-aanvragen en beheer-planning. */
export async function getCameraEventsDb(): Promise<CameraEventOption[]> {
    const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Amsterdam' });
    try {
        const [rows, activeEventRequests] = await Promise.all([
            db
                .select({
                    id: schema.events.id,
                    name: schema.events.name,
                    event_date: schema.events.event_date,
                    event_time: schema.events.event_time,
                    event_date_end: schema.events.event_date_end,
                    event_time_end: schema.events.event_time_end,
                    committee_id: schema.events.committee_id,
                    status: schema.events.status,
                })
                .from(schema.events)
                .where(gte(schema.events.event_date, today))
                .orderBy(asc(schema.events.event_date), asc(schema.events.name))
                .limit(200),
            db
                .select({
                    event_id: schema.camera_requests.event_id,
                    status: schema.camera_requests.status,
                })
                .from(schema.camera_requests)
                .where(
                    and(
                        isNotNull(schema.camera_requests.event_id),
                        inArray(schema.camera_requests.status, ['requested', 'approved']),
                    ),
                ),
        ]);

        const statusByEventId = new Map<number, 'requested' | 'approved'>();
        for (const req of activeEventRequests) {
            if (req.event_id === null) continue;
            const prev = statusByEventId.get(req.event_id);
            if (req.status === 'approved' || prev !== 'approved') {
                statusByEventId.set(req.event_id, req.status === 'approved' ? 'approved' : 'requested');
            }
        }

        return rows.map((e) => ({
            id: e.id,
            name: e.name,
            start_date: e.event_date,
            start_time: hhmm(e.event_time),
            end_date: e.event_date_end ?? e.event_date,
            end_time: hhmm(e.event_time_end),
            committee_id: e.committee_id,
            status: e.status,
            existing_request_status: statusByEventId.get(e.id) ?? null,
        }));
    } catch (error) {
        safeConsoleError('[beheer-camera.queries.ts][getCameraEventsDb] Error:', error);
        throw error;
    }
}

/** Verifieert of een event-ID bestaat in `events` en geeft het geldige ID (of null) terug. */
export async function resolveCameraEventIdDb(eventId: number | null): Promise<number | null> {
    if (!eventId) return null;
    const evRows = await db
        .select({ id: schema.events.id })
        .from(schema.events)
        .where(eq(schema.events.id, eventId))
        .limit(1);
    return evRows.length > 0 ? evRows[0].id : null;
}

function isoDateOnly(value: string | null | undefined): string | null {
    if (!value) return null;
    const match = /^(\d{4}-\d{2}-\d{2})/.exec(value.trim());
    return match ? match[1] : null;
}

/** Alle koppelbare activiteiten (events, reizen, kroegentocht en intro) voor camera-beheer. */
export async function getCameraScheduleOptionsDb(): Promise<CameraScheduleEventOption[]> {
    const cutoff = new Date(Date.now() - 30 * DAY_MS).toLocaleDateString('sv-SE', { timeZone: 'Europe/Amsterdam' });
    try {
        const [eventRows, tripRows, pubCrawlRows, introRows] = await Promise.all([
            db
                .select({
                    id: schema.events.id,
                    name: schema.events.name,
                    event_date: schema.events.event_date,
                    event_time: schema.events.event_time,
                    event_date_end: schema.events.event_date_end,
                    event_time_end: schema.events.event_time_end,
                    status: schema.events.status,
                })
                .from(schema.events)
                .where(gte(schema.events.event_date, cutoff))
                .orderBy(asc(schema.events.event_date), asc(schema.events.name))
                .limit(200),
            db
                .select({
                    id: schema.trips.id,
                    name: schema.trips.name,
                    start_date: schema.trips.start_date,
                    end_date: schema.trips.end_date,
                    status: schema.trips.status,
                })
                .from(schema.trips)
                .orderBy(desc(schema.trips.start_date))
                .limit(50),
            db
                .select({
                    id: schema.pub_crawl_events.id,
                    name: schema.pub_crawl_events.name,
                    date: schema.pub_crawl_events.date,
                })
                .from(schema.pub_crawl_events)
                .orderBy(desc(schema.pub_crawl_events.date))
                .limit(50),
            db
                .select({
                    id: schema.intro_planning.id,
                    title: schema.intro_planning.title,
                    day: schema.intro_planning.day,
                    date: schema.intro_planning.date,
                    time_start: schema.intro_planning.time_start,
                    time_end: schema.intro_planning.time_end,
                    status: schema.intro_planning.status,
                })
                .from(schema.intro_planning)
                .where(gte(schema.intro_planning.date, cutoff))
                .orderBy(asc(schema.intro_planning.date), asc(schema.intro_planning.time_start))
                .limit(100),
        ]);

        const options: CameraScheduleEventOption[] = [];

        for (const e of eventRows) {
            options.push({
                key: `event:${e.id}`,
                source: 'event',
                event_id: e.id,
                name: e.name,
                start_date: e.event_date,
                start_time: hhmm(e.event_time),
                end_date: e.event_date_end ?? e.event_date,
                end_time: hhmm(e.event_time_end),
                status: e.status,
            });
        }

        for (const t of tripRows) {
            const start = isoDateOnly(t.start_date);
            if (!start || !t.name || start < cutoff) continue;
            options.push({
                key: `trip:${t.id}`,
                source: 'trip',
                event_id: null,
                name: t.name,
                start_date: start,
                start_time: null,
                end_date: isoDateOnly(t.end_date) ?? start,
                end_time: null,
                status: t.status,
            });
        }

        for (const pc of pubCrawlRows) {
            const start = isoDateOnly(pc.date);
            if (!start || start < cutoff) continue;
            const timeMatch = /[T ](\d{2}:\d{2})/.exec(pc.date ?? '');
            const startTime = timeMatch ? timeMatch[1] : null;
            options.push({
                key: `pub_crawl:${pc.id}`,
                source: 'pub_crawl',
                event_id: null,
                name: pc.name,
                start_date: start,
                start_time: startTime,
                end_date: start,
                end_time: null,
                status: null,
            });
        }

        for (const intro of introRows) {
            options.push({
                key: `intro:${intro.id}`,
                source: 'intro',
                event_id: null,
                name: `Intro: ${intro.title}`,
                start_date: intro.date,
                start_time: hhmm(intro.time_start),
                end_date: intro.date,
                end_time: hhmm(intro.time_end),
                status: intro.status,
            });
        }

        return options;
    } catch (error) {
        safeConsoleError('[beheer-camera.queries.ts][getCameraScheduleOptionsDb] Error:', error);
        throw error;
    }
}

export async function getUserNamesByIdsDb(userIds: Iterable<string>): Promise<Map<string, string>> {
    const ids = Array.from(new Set(userIds));
    if (ids.length === 0) return new Map();

    const rows = await db
        .select({
            id: schema.directus_users.id,
            first_name: schema.directus_users.first_name,
            last_name: schema.directus_users.last_name,
        })
        .from(schema.directus_users)
        .where(inArray(schema.directus_users.id, ids));

    return new Map(rows.map((r) => [r.id, fullName(r.first_name, r.last_name)]));
}

export async function getCameraRequestsDb(): Promise<CameraBeheerRequest[]> {
    try {
        const rows = await db
            .select({
                r: schema.camera_requests,
                first_name: schema.directus_users.first_name,
                last_name: schema.directus_users.last_name,
                email: schema.directus_users.email,
            })
            .from(schema.camera_requests)
            .leftJoin(schema.directus_users, eq(schema.camera_requests.requester_id, schema.directus_users.id))
            .orderBy(desc(schema.camera_requests.start_date), desc(schema.camera_requests.start_time))
            .limit(500);

        const photographerIds = rows.flatMap(({ r }) =>
            [r.proposed_photographer_user_id, r.assigned_photographer_user_id].filter((id): id is string => Boolean(id)),
        );
        const nameById = await getUserNamesByIdsDb(photographerIds);

        const mapped = rows.map(({ r, first_name, last_name, email }) => ({
            id: r.id,
            event_id: r.event_id,
            event_name: r.event_name,
            start_date: r.start_date,
            start_time: hhmm(r.start_time),
            end_date: r.end_date,
            end_time: hhmm(r.end_time),
            status: r.status as CameraRequestStatus,
            photo_status: r.photo_status as CameraPhotoStatus,
            proposed_photographer_user_id: r.proposed_photographer_user_id,
            assigned_photographer_user_id: r.assigned_photographer_user_id,
            proposed_photographer_name: r.proposed_photographer_user_id
                ? (nameById.get(r.proposed_photographer_user_id) ?? null)
                : null,
            assigned_photographer_name: r.assigned_photographer_user_id
                ? (nameById.get(r.assigned_photographer_user_id) ?? null)
                : null,
            note: r.note,
            note_admin: r.note_admin,
            requester_id: r.requester_id,
            requester_name: fullName(first_name, last_name),
            requester_email: email,
            created_at: r.created_at,
            overlap: false,
            overlaps_with: [] as string[],
        }));

        const active = mapped.filter((r) => r.status === 'requested' || r.status === 'approved');
        for (const r of active) {
            const others = active.filter((o) => o.id !== r.id && periodsOverlap(r, o));
            r.overlap = others.length > 0;
            r.overlaps_with = others.map(
                (o) =>
                    `${o.event_name} (${o.start_date}${o.end_date !== o.start_date ? ` t/m ${o.end_date}` : ''}, ${o.status === 'approved' ? 'goedgekeurd' : 'aangevraagd'}, ${o.requester_name})`,
            );
        }
        return mapped;
    } catch (error) {
        safeConsoleError('[beheer-camera.queries.ts][getCameraRequestsDb] Error:', error);
        throw error;
    }
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Aantal hele dagen dat `date` na `agreed` ligt (0 als op tijd). Datums als YYYY-MM-DD. */
function daysAfter(date: string, agreed: string): number {
    const diff = Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${agreed}T00:00:00Z`)) / DAY_MS);
    return Math.max(0, diff);
}

export async function getCameraLoansDb(): Promise<CameraBeheerLoan[]> {
    try {
        const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Amsterdam' });
        const rows = await db
            .select({
                l: schema.camera_loans,
                r: schema.camera_requests,
                first_name: schema.directus_users.first_name,
                last_name: schema.directus_users.last_name,
            })
            .from(schema.camera_loans)
            .innerJoin(schema.camera_requests, eq(schema.camera_loans.request_id, schema.camera_requests.id))
            .leftJoin(schema.directus_users, eq(schema.camera_requests.requester_id, schema.directus_users.id))
            .orderBy(desc(schema.camera_loans.handed_out_at))
            .limit(500);

        const photographerIds = rows
            .map(({ r }) => r.assigned_photographer_user_id)
            .filter((id): id is string => Boolean(id));
        const nameById = await getUserNamesByIdsDb(photographerIds);

        return rows.map(({ l, r, first_name, last_name }) => {
            return {
                id: l.id,
                request_id: l.request_id,
                borrower_name: fullName(first_name, last_name),
                event_name: r.event_name,
                photographer_name: r.assigned_photographer_user_id
                    ? (nameById.get(r.assigned_photographer_user_id) ?? null)
                    : null,
                start_date: r.start_date,
                agreed_end_date: r.end_date,
                handed_out_at: l.handed_out_at,
                returned_on: l.returned_on,
                handout_note: l.handout_note,
                condition_on_return: l.condition_on_return,
                days_late: daysAfter(l.returned_on ?? today, r.end_date),
            };
        });
    } catch (error) {
        safeConsoleError('[beheer-camera.queries.ts][getCameraLoansDb] Error:', error);
        throw error;
    }
}

export interface PhotographerFeedItem {
    id: string;
    event_id: number | null;
    event_name: string;
    start_date: string;
    start_time: string | null;
    end_date: string;
    end_time: string | null;
    location: string | null;
    requester_name: string;
    note: string | null;
    note_admin: string | null;
}

/** Account-id bij een (kalender-token) e-mailadres, of null als er geen account bij hoort. */
export async function getUserIdByEmailDb(email: string): Promise<string | null> {
    try {
        const rows = await db
            .select({ id: schema.directus_users.id })
            .from(schema.directus_users)
            .where(sql`lower(${schema.directus_users.email}) = ${email.trim().toLowerCase()}`)
            .limit(1);
        return rows[0]?.id ?? null;
    } catch (error) {
        safeConsoleError('[beheer-camera.queries.ts][getUserIdByEmailDb] Error:', error);
        throw error;
    }
}

/**
 * Goedgekeurde aanvragen waarop deze fotograaf is ingepland, voor de persoonlijke agenda-feed.
 * Neemt ook de afgelopen 60 dagen mee zodat recente items niet direct uit de agenda verdwijnen.
 */
export async function getPhotographerFeedDb(userId: string): Promise<PhotographerFeedItem[]> {
    try {
        const since = new Date(Date.now() - 60 * 24 * 60 * 60 * 1000).toLocaleDateString('sv-SE', {
            timeZone: 'Europe/Amsterdam',
        });
        const rows = await db
            .select({
                r: schema.camera_requests,
                location: schema.events.location,
                first_name: schema.directus_users.first_name,
                last_name: schema.directus_users.last_name,
            })
            .from(schema.camera_requests)
            .leftJoin(schema.events, eq(schema.camera_requests.event_id, schema.events.id))
            .leftJoin(schema.directus_users, eq(schema.camera_requests.requester_id, schema.directus_users.id))
            .where(
                and(
                    eq(schema.camera_requests.assigned_photographer_user_id, userId),
                    eq(schema.camera_requests.status, 'approved'),
                    gte(schema.camera_requests.end_date, since),
                ),
            )
            .orderBy(asc(schema.camera_requests.start_date))
            .limit(300);

        return rows.map(({ r, location, first_name, last_name }) => ({
            id: r.id,
            event_id: r.event_id,
            event_name: r.event_name,
            start_date: r.start_date,
            start_time: hhmm(r.start_time),
            end_date: r.end_date,
            end_time: hhmm(r.end_time),
            location: location ?? null,
            requester_name: fullName(first_name, last_name),
            note: r.note,
            note_admin: r.note_admin,
        }));
    } catch (error) {
        safeConsoleError('[beheer-camera.queries.ts][getPhotographerFeedDb] Error:', error);
        throw error;
    }
}

export interface CameraPhotoStatusItem {
    id: string;
    event_id: number | null;
    event_name: string;
    start_date: string;
    end_date: string;
    photographer_name: string | null;
    photo_status: CameraPhotoStatus;
}

/** Alle goedgekeurde aanvragen van afgelopen evenementen (einddatum vóór vandaag, net als het archief), zonder limiet. */
export async function getCameraPhotoStatusDb(today: string): Promise<CameraPhotoStatusItem[]> {
    try {
        const rows = await db
            .select({
                id: schema.camera_requests.id,
                event_id: schema.camera_requests.event_id,
                event_name: schema.camera_requests.event_name,
                start_date: schema.camera_requests.start_date,
                end_date: schema.camera_requests.end_date,
                photographer_id: schema.camera_requests.assigned_photographer_user_id,
                photo_status: schema.camera_requests.photo_status,
            })
            .from(schema.camera_requests)
            .where(and(eq(schema.camera_requests.status, 'approved'), lt(schema.camera_requests.end_date, today)))
            .orderBy(desc(schema.camera_requests.start_date));

        const nameById = await getUserNamesByIdsDb(
            rows.map((r) => r.photographer_id).filter((id): id is string => Boolean(id)),
        );

        return rows.map(({ photographer_id, photo_status, ...r }) => ({
            ...r,
            photographer_name: photographer_id ? (nameById.get(photographer_id) ?? null) : null,
            photo_status: photo_status as CameraPhotoStatus,
        }));
    } catch (error) {
        safeConsoleError('[beheer-camera.queries.ts][getCameraPhotoStatusDb] Error:', error);
        throw error;
    }
}
