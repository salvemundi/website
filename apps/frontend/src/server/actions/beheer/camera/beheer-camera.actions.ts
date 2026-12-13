'use server';

import { requireBeheerFeature } from '@/server/auth/auth-utils';
import { withBeheerAction } from '@/server/actions/action-wrapper';
import { db, schema } from '@salvemundi/db';
import { and, eq, ilike, isNull, lte, gte, ne, or } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';
import {
    handoutCameraSchema,
    returnCameraSchema,
    saveCameraRequestSchema,
    scheduleCameraRequestSchema,
    setCameraPhotoStatusSchema,
    type CameraMemberOption,
} from '@salvemundi/validations';
import { periodsOverlap, type CameraPeriod } from '@/shared/lib/camera-period';
import { formatMailPeriod, getUserMailInfo, sendCameraMail } from '@/server/utils/camera-mail';
import {
    getCameraTeamMemberByUserIdDb,
    getUserNamesByIdsDb,
    resolveCameraEventIdDb,
} from '@/server/queries/camera/beheer-camera.queries';
import { safeConsoleError } from '@/server/utils/logger';

type Result = { success: true } | { success: false; error: string };

const GENERIC_ERROR = 'Er ging iets mis. Probeer het later opnieuw.';
const PHOTOGRAPHER_REQUIRED = 'Kies eerst wie de fotograaf is; een goedgekeurde aanvraag heeft altijd een fotograaf.';
const CAMERA_MANAGE_FORBIDDEN = 'Alleen Camera-teamleiders en het bestuur mogen camera-aanvragen en uitleningen wijzigen.';

function revalidate(): void {
    revalidatePath('/beheer/camera');
    revalidatePath('/beheer/camera/fotos');
    revalidatePath('/camera');
}

const DECISION_LABEL = { approved: 'goedgekeurd', rejected: 'afgewezen', cancelled: 'geannuleerd' } as const;

async function notifyDecision(
    request: typeof schema.camera_requests.$inferSelect,
    status: 'approved' | 'rejected' | 'cancelled',
    photographerName: string | null,
    note: string | null,
): Promise<void> {
    try {
        const requester = await getUserMailInfo(request.requester_id);
        if (!requester?.email) return;

        await sendCameraMail(requester.email, 'camera-request-decision', {
            name: requester.name,
            approved: status === 'approved',
            statusLabel: DECISION_LABEL[status],
            eventName: request.event_name,
            period: formatMailPeriod(request),
            photographer: photographerName,
            note,
        });
    } catch (error) {
        safeConsoleError('[beheer-camera.actions.ts][notifyDecision] Error:', error);
    }
}

async function notifyAssignedPhotographer(
    photographerUserId: string,
    request: { event_name: string } & CameraPeriod,
    requesterId: string,
    note: string | null,
): Promise<void> {
    try {
        const [photographer, requester] = await Promise.all([
            getUserMailInfo(photographerUserId),
            getUserMailInfo(requesterId),
        ]);
        if (!photographer?.email) return;

        await sendCameraMail(photographer.email, 'camera-photographer-assigned', {
            name: photographer.name,
            eventName: request.event_name,
            period: formatMailPeriod(request),
            requesterName: requester?.name ?? null,
            note,
        });
    } catch (error) {
        safeConsoleError('[beheer-camera.actions.ts][notifyAssignedPhotographer] Error:', error);
    }
}

async function resolveRequesterId(requesterId: string | null | undefined, fallbackUserId: string): Promise<string | null> {
    if (!requesterId || requesterId === fallbackUserId) return fallbackUserId;
    const rows = await db
        .select({ id: schema.directus_users.id })
        .from(schema.directus_users)
        .where(eq(schema.directus_users.id, requesterId))
        .limit(1);
    return rows.length > 0 ? rows[0].id : null;
}

async function findApprovedOverlap(period: CameraPeriod, excludeId?: string) {
    const others = await db
        .select()
        .from(schema.camera_requests)
        .where(
            and(
                eq(schema.camera_requests.status, 'approved'),
                excludeId ? ne(schema.camera_requests.id, excludeId) : undefined,
                lte(schema.camera_requests.start_date, period.end_date),
                gte(schema.camera_requests.end_date, period.start_date),
            ),
        );
    return others.find((o) => periodsOverlap(period, o)) ?? null;
}

const executeSaveCameraRequest = withBeheerAction({
    actionName: 'beheer-camera.saveCameraRequest',
    feature: 'camera',
    requireLeader: true,
    leaderErrorMessage: CAMERA_MANAGE_FORBIDDEN,
    schema: saveCameraRequestSchema,
    validationErrorMessage: 'Ongeldige invoer',
    fallbackErrorMessage: GENERIC_ERROR,
    audit: {
        action: 'camera.request.updated',
        failureAction: 'camera.request.update_failed',
    },
    handler: async (data, ctx): Promise<Result> => {
        const found = await db
            .select()
            .from(schema.camera_requests)
            .where(eq(schema.camera_requests.id, data.id))
            .limit(1);
        if (found.length === 0) return { success: false, error: 'Aanvraag niet gevonden.' };
        const request = found[0];

        if (data.status === 'approved' && !data.assigned_photographer_user_id) {
            return { success: false, error: PHOTOGRAPHER_REQUIRED };
        }

        let assignedPhotographerName: string | null = null;
        if (data.assigned_photographer_user_id) {
            const photographerChanged = data.assigned_photographer_user_id !== request.assigned_photographer_user_id;
            if (photographerChanged) {
                const member = await getCameraTeamMemberByUserIdDb(data.assigned_photographer_user_id);
                if (!member) return { success: false, error: 'De gekozen fotograaf is geen lid van het Camera-team.' };
                assignedPhotographerName = member.name;
            } else {
                const names = await getUserNamesByIdsDb([data.assigned_photographer_user_id]);
                assignedPhotographerName = names.get(data.assigned_photographer_user_id) ?? null;
            }
        }

        const nextEventId =
            data.event_id === undefined ? request.event_id : await resolveCameraEventIdDb(data.event_id);
        const nextEventName = data.event_name ?? request.event_name;
        const nextStartDate = data.start_date ?? request.start_date;
        const nextStartTime = data.start_time === undefined ? request.start_time : data.start_time;
        const nextEndDate = data.end_date ?? request.end_date;
        const nextEndTime = data.end_time === undefined ? request.end_time : data.end_time;

        if (nextEndDate < nextStartDate) {
            return { success: false, error: 'De einddatum mag niet voor de startdatum liggen.' };
        }
        if (nextStartDate === nextEndDate && nextStartTime && nextEndTime && nextEndTime <= nextStartTime) {
            return { success: false, error: 'De eindtijd moet na de starttijd liggen.' };
        }

        const nextRequesterId = await resolveRequesterId(data.requester_id, request.requester_id);
        if (!nextRequesterId) return { success: false, error: 'Geselecteerde aanvrager niet gevonden.' };

        const nextPeriod: CameraPeriod = {
            start_date: nextStartDate,
            start_time: nextStartTime,
            end_date: nextEndDate,
            end_time: nextEndTime,
        };

        // De camera kan niet aan twee aanvragen tegelijk worden goedgekeurd.
        if (data.status === 'approved') {
            const clash = await findApprovedOverlap(nextPeriod, data.id);
            if (clash) {
                return {
                    success: false,
                    error: `Overlap met een al goedgekeurde aanvraag (${clash.event_name}). Pas eerst die aanvraag aan.`,
                };
            }
        }

        const nextPayload = {
            event_id: nextEventId,
            event_name: nextEventName,
            start_date: nextStartDate,
            start_time: nextStartTime,
            end_date: nextEndDate,
            end_time: nextEndTime,
            requester_id: nextRequesterId,
            status: data.status,
            photo_status: data.photo_status,
            assigned_photographer_user_id: data.assigned_photographer_user_id,
            note_admin: data.note_admin,
        };

        ctx.setAudit({
            resource: { type: 'camera_request', id: request.id, label: nextEventName },
            before: {
                event_id: request.event_id,
                event_name: request.event_name,
                start_date: request.start_date,
                start_time: request.start_time,
                end_date: request.end_date,
                end_time: request.end_time,
                requester_id: request.requester_id,
                status: request.status,
                photo_status: request.photo_status,
                assigned_photographer_user_id: request.assigned_photographer_user_id,
                note_admin: request.note_admin,
            },
            after: nextPayload,
        });

        await db
            .update(schema.camera_requests)
            .set({
                ...nextPayload,
                updated_at: new Date().toISOString(),
            })
            .where(eq(schema.camera_requests.id, data.id));

        revalidate();

        const updatedRequest = { ...request, ...nextPayload };

        // Aanvrager mailen als de beslissing is veranderd (niet bij alleen een foto-status of opmerking).
        if (data.status !== 'requested' && data.status !== request.status) {
            await notifyDecision(updatedRequest, data.status, assignedPhotographerName, data.note_admin);
        }

        // Toegewezen fotograaf mailen als deze nieuw is toegewezen of gewijzigd bij een actieve aanvraag.
        if (
            data.assigned_photographer_user_id &&
            data.assigned_photographer_user_id !== request.assigned_photographer_user_id &&
            (data.status === 'approved' || data.status === 'requested')
        ) {
            await notifyAssignedPhotographer(
                data.assigned_photographer_user_id,
                updatedRequest,
                nextRequesterId,
                data.note_admin,
            );
        }

        return { success: true };
    },
});

/** Beslissing, toegewezen fotograaf en opmerking van het beheer opslaan. */
export async function saveCameraRequestAction(input: unknown): Promise<Result> {
    return executeSaveCameraRequest(input);
}

/** Actieve leden zoeken om als aanvrager van een aanvraag te koppelen. */
export async function searchCameraMembersAction(query: string): Promise<CameraMemberOption[]> {
    const { isLeader } = await requireBeheerFeature('camera');
    if (!isLeader) {
        throw new Error(CAMERA_MANAGE_FORBIDDEN);
    }

    const q = query.trim();
    if (q.length < 2 || q.length > 50) return [];
    const like = `%${q.replace(/[%_\\]/g, '\\$&')}%`;

    try {
        const rows = await db
            .select({
                id: schema.directus_users.id,
                first_name: schema.directus_users.first_name,
                last_name: schema.directus_users.last_name,
            })
            .from(schema.directus_users)
            .where(
                and(
                    eq(schema.directus_users.membership_status, 'active'),
                    or(ilike(schema.directus_users.first_name, like), ilike(schema.directus_users.last_name, like)),
                ),
            )
            .limit(10);
        return rows.map((r) => ({
            id: r.id,
            name: `${r.first_name ?? ''} ${r.last_name ?? ''}`.trim() || 'Onbekend',
        }));
    } catch (error) {
        safeConsoleError('[beheer-camera.actions.ts][searchCameraMembersAction] Error:', error);
        return [];
    }
}

const executeHandoutCamera = withBeheerAction({
    actionName: 'beheer-camera.handoutCamera',
    feature: 'camera',
    requireLeader: true,
    leaderErrorMessage: CAMERA_MANAGE_FORBIDDEN,
    schema: handoutCameraSchema,
    validationErrorMessage: 'Ongeldige invoer',
    fallbackErrorMessage: GENERIC_ERROR,
    audit: {
        action: 'camera.loan.created',
        failureAction: 'camera.loan.create_failed',
    },
    handler: async (data, ctx): Promise<Result> => {
        const found = await db
            .select({
                status: schema.camera_requests.status,
                event_name: schema.camera_requests.event_name,
            })
            .from(schema.camera_requests)
            .where(eq(schema.camera_requests.id, data.request_id))
            .limit(1);
        if (found.length === 0) return { success: false, error: 'Aanvraag niet gevonden.' };
        if (found[0].status !== 'approved') {
            return { success: false, error: 'Alleen goedgekeurde aanvragen kunnen worden meegegeven.' };
        }

        // De camera kan maar aan één persoon tegelijk zijn meegegeven.
        const open = await db
            .select({ event_name: schema.camera_requests.event_name })
            .from(schema.camera_loans)
            .innerJoin(schema.camera_requests, eq(schema.camera_loans.request_id, schema.camera_requests.id))
            .where(isNull(schema.camera_loans.returned_on))
            .limit(1);
        if (open.length > 0) {
            return {
                success: false,
                error: `De camera is nog uitgeleend (${open[0].event_name}). Registreer eerst het terugbrengen.`,
            };
        }

        const existing = await db
            .select({ id: schema.camera_loans.id })
            .from(schema.camera_loans)
            .where(eq(schema.camera_loans.request_id, data.request_id))
            .limit(1);
        if (existing.length > 0) return { success: false, error: 'Deze aanvraag is al meegegeven.' };

        const [created] = await db
            .insert(schema.camera_loans)
            .values({
                request_id: data.request_id,
                // Altijd de hele set; de kolom blijft voor oudere uitleningen bestaan.
                checklist: { full_kit: true },
                handout_note: data.note,
            })
            .returning({ id: schema.camera_loans.id });

        ctx.setAudit({
            resource: { type: 'camera_loan', id: created.id, label: found[0].event_name },
            after: {
                request_id: data.request_id,
                handout_note: data.note,
            },
        });

        revalidate();
        return { success: true };
    },
});

/** Camera meegeven aan de aanvrager van een goedgekeurde aanvraag. */
export async function handoutCameraAction(input: unknown): Promise<Result> {
    return executeHandoutCamera(input);
}

const executeReturnCamera = withBeheerAction({
    actionName: 'beheer-camera.returnCamera',
    feature: 'camera',
    requireLeader: true,
    leaderErrorMessage: CAMERA_MANAGE_FORBIDDEN,
    schema: returnCameraSchema,
    validationErrorMessage: 'Ongeldige invoer',
    fallbackErrorMessage: GENERIC_ERROR,
    audit: {
        action: 'camera.loan.returned',
        failureAction: 'camera.loan.return_failed',
    },
    handler: async (data, ctx): Promise<Result> => {
        const existing = await db
            .select({
                id: schema.camera_loans.id,
                returned_on: schema.camera_loans.returned_on,
                condition_on_return: schema.camera_loans.condition_on_return,
                event_name: schema.camera_requests.event_name,
            })
            .from(schema.camera_loans)
            .innerJoin(schema.camera_requests, eq(schema.camera_loans.request_id, schema.camera_requests.id))
            .where(eq(schema.camera_loans.id, data.id))
            .limit(1);

        if (existing.length === 0 || existing[0].returned_on !== null) {
            return { success: false, error: 'Deze uitleen is al afgerond of bestaat niet.' };
        }

        const updated = await db
            .update(schema.camera_loans)
            .set({ returned_on: data.returned_on, condition_on_return: data.condition })
            .where(and(eq(schema.camera_loans.id, data.id), isNull(schema.camera_loans.returned_on)))
            .returning({ id: schema.camera_loans.id });
        if (updated.length === 0) return { success: false, error: 'Deze uitleen is al afgerond of bestaat niet.' };

        ctx.setAudit({
            resource: { type: 'camera_loan', id: data.id, label: existing[0].event_name },
            before: { returned_on: null, condition_on_return: existing[0].condition_on_return },
            after: { returned_on: data.returned_on, condition_on_return: data.condition },
        });

        revalidate();
        return { success: true };
    },
});

/** Terugbrengen van de camera registreren. */
export async function returnCameraAction(input: unknown): Promise<Result> {
    return executeReturnCamera(input);
}

const executeScheduleCameraRequest = withBeheerAction({
    actionName: 'beheer-camera.scheduleCameraRequest',
    feature: 'camera',
    requireLeader: true,
    leaderErrorMessage: CAMERA_MANAGE_FORBIDDEN,
    schema: scheduleCameraRequestSchema,
    validationErrorMessage: 'Ongeldige invoer',
    fallbackErrorMessage: GENERIC_ERROR,
    audit: {
        action: 'camera.request.scheduled',
        failureAction: 'camera.request.schedule_failed',
    },
    handler: async (data, ctx): Promise<Result> => {
        if (data.status === 'approved' && !data.assigned_photographer_user_id) {
            return { success: false, error: PHOTOGRAPHER_REQUIRED };
        }
        if (data.assigned_photographer_user_id) {
            const member = await getCameraTeamMemberByUserIdDb(data.assigned_photographer_user_id);
            if (!member) return { success: false, error: 'De gekozen fotograaf is geen lid van het Camera-team.' };
        }

        const requesterId = await resolveRequesterId(data.requester_id, ctx.user.id);
        if (!requesterId) return { success: false, error: 'Geselecteerde aanvrager niet gevonden.' };

        if (data.status === 'approved') {
            const clash = await findApprovedOverlap(data);
            if (clash) {
                return {
                    success: false,
                    error: `Overlap met een al goedgekeurde aanvraag (${clash.event_name}). Pas eerst die aanvraag aan.`,
                };
            }
        }

        const eventId = await resolveCameraEventIdDb(data.event_id);
        const payload = {
            requester_id: requesterId,
            event_id: eventId,
            event_name: data.event_name,
            start_date: data.start_date,
            start_time: data.start_time,
            end_date: data.end_date,
            end_time: data.end_time,
            assigned_photographer_user_id: data.assigned_photographer_user_id,
            note_admin: data.note_admin,
            status: data.status,
        };

        const [created] = await db
            .insert(schema.camera_requests)
            .values({
                ...payload,
                photo_status: 'not_started',
            })
            .returning({ id: schema.camera_requests.id });

        ctx.setAudit({
            resource: { type: 'camera_request', id: created.id, label: data.event_name },
            after: payload,
        });

        revalidate();

        if (data.assigned_photographer_user_id) {
            await notifyAssignedPhotographer(
                data.assigned_photographer_user_id,
                data,
                requesterId,
                data.note_admin,
            );
        }

        return { success: true };
    },
});

/** Handmatig een camera-aanvraag inplannen vanuit beheer (gekoppeld aan een activiteit of los moment). */
export async function scheduleCameraRequestAction(input: unknown): Promise<Result> {
    return executeScheduleCameraRequest(input);
}

const executeSetCameraPhotoStatus = withBeheerAction({
    actionName: 'beheer-camera.setPhotoStatus',
    feature: 'camera',
    // Fotografen werken zelf hun foto-status bij, dus hier is geen teamleider nodig.
    schema: setCameraPhotoStatusSchema,
    validationErrorMessage: 'Ongeldige invoer',
    fallbackErrorMessage: GENERIC_ERROR,
    audit: {
        action: 'camera.request.photo_status_updated',
        failureAction: 'camera.request.photo_status_update_failed',
    },
    handler: async (data, ctx): Promise<Result> => {
        const found = await db
            .select({
                status: schema.camera_requests.status,
                photo_status: schema.camera_requests.photo_status,
                event_name: schema.camera_requests.event_name,
            })
            .from(schema.camera_requests)
            .where(eq(schema.camera_requests.id, data.id))
            .limit(1);
        if (found.length === 0) return { success: false, error: 'Aanvraag niet gevonden.' };
        if (found[0].status !== 'approved') {
            return { success: false, error: "Alleen goedgekeurde aanvragen hebben een foto-status." };
        }
        if (found[0].photo_status === data.photo_status) return { success: true };

        await db
            .update(schema.camera_requests)
            .set({ photo_status: data.photo_status, updated_at: new Date().toISOString() })
            .where(eq(schema.camera_requests.id, data.id));

        ctx.setAudit({
            resource: { type: 'camera_request', id: data.id, label: found[0].event_name },
            before: { photo_status: found[0].photo_status },
            after: { photo_status: data.photo_status },
        });

        revalidate();
        return { success: true };
    },
});

/** Foto-status (nog niet geëdit / aan het editen / klaar-online) van een geweest evenement bijwerken. */
export async function setCameraPhotoStatusAction(input: unknown): Promise<Result> {
    return executeSetCameraPhotoStatus(input);
}
