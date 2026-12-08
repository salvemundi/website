import 'server-only';

import { db, schema } from '@salvemundi/db';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { safeConsoleError } from '@/server/utils/logger';
import { hhmm, periodsOverlap } from '@/shared/lib/camera-period';
import { COMMITTEES } from '@/shared/lib/permissions-config';
import type {
    CameraBeheerLoan,
    CameraChecklist,
    CameraPhotoStatus,
    CameraPhotographerOption,
    CameraBeheerRequest,
    CameraRequestStatus,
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
        return [];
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
        return null;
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
        return [];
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
            const checklist = l.checklist as CameraChecklist;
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
                checklist,
                complete: Object.values(checklist).every(Boolean),
                handout_note: l.handout_note,
                condition_on_return: l.condition_on_return,
                days_late: daysAfter(l.returned_on ?? today, r.end_date),
            };
        });
    } catch (error) {
        safeConsoleError('[beheer-camera.queries.ts][getCameraLoansDb] Error:', error);
        return [];
    }
}
