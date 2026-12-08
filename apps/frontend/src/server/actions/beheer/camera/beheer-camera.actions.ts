'use server';

import { requireBeheerFeature } from '@/server/auth/auth-utils';
import { withBeheerAction } from '@/server/actions/action-wrapper';
import { db, schema } from '@salvemundi/db';
import { and, eq, ilike, isNull, lte, gte, ne, or } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import {
    handoutCameraSchema,
    returnCameraSchema,
    saveCameraRequestSchema,
    type CameraMemberOption,
} from '@salvemundi/validations';
import { periodsOverlap } from '@/shared/lib/camera-period';
import { formatMailPeriod, getUserMailInfo, sendCameraMail } from '@/server/utils/camera-mail';
import { getCameraTeamMemberByUserIdDb } from '@/server/queries/camera/beheer-camera.queries';
import { safeConsoleError } from '@/server/utils/logger';

type Result = { success: true } | { success: false; error: string };

const GENERIC_ERROR = 'Er ging iets mis. Probeer het later opnieuw.';
const CAMERA_MANAGE_FORBIDDEN = 'Alleen Camera-teamleiders en het bestuur mogen camera-aanvragen en uitleningen wijzigen.';

function revalidate(): void {
    revalidatePath('/beheer/camera');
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

        let assignedPhotographerName: string | null = null;
        if (data.assigned_photographer_user_id) {
            const member = await getCameraTeamMemberByUserIdDb(data.assigned_photographer_user_id);
            if (!member) return { success: false, error: 'Deze fotograaf is geen lid van het Camera-team.' };
            assignedPhotographerName = member.name;
        }

        // De camera kan niet aan twee aanvragen tegelijk worden goedgekeurd.
        if (data.status === 'approved') {
            const others = await db
                .select()
                .from(schema.camera_requests)
                .where(
                    and(
                        eq(schema.camera_requests.status, 'approved'),
                        ne(schema.camera_requests.id, data.id),
                        lte(schema.camera_requests.start_date, request.end_date),
                        gte(schema.camera_requests.end_date, request.start_date),
                    ),
                );
            const clash = others.find((o) => periodsOverlap(request, o));
            if (clash) {
                return {
                    success: false,
                    error: `Overlap met een al goedgekeurde aanvraag (${clash.event_name}). Pas eerst die aanvraag aan.`,
                };
            }
        }

        ctx.setAudit({
            resource: { type: 'camera_request', id: request.id, label: request.event_name },
            before: {
                status: request.status,
                photo_status: request.photo_status,
                assigned_photographer_user_id: request.assigned_photographer_user_id,
                note_admin: request.note_admin,
            },
            after: {
                status: data.status,
                photo_status: data.photo_status,
                assigned_photographer_user_id: data.assigned_photographer_user_id,
                note_admin: data.note_admin,
            },
        });

        await db
            .update(schema.camera_requests)
            .set({
                status: data.status,
                photo_status: data.photo_status,
                assigned_photographer_user_id: data.assigned_photographer_user_id,
                note_admin: data.note_admin,
                updated_at: new Date().toISOString(),
            })
            .where(eq(schema.camera_requests.id, data.id));

        revalidate();

        // Aanvrager mailen als de beslissing is veranderd (niet bij alleen een foto-status of opmerking).
        if (data.status !== 'requested' && data.status !== request.status) {
            await notifyDecision(request, data.status, assignedPhotographerName, data.note_admin);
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
                checklist: data.checklist,
                handout_note: data.note,
            })
            .returning({ id: schema.camera_loans.id });

        ctx.setAudit({
            resource: { type: 'camera_loan', id: created.id, label: found[0].event_name },
            after: {
                request_id: data.request_id,
                checklist: data.checklist,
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

const updateCameraRequesterSchema = z.object({
    requestId: z.string().uuid(),
    userId: z.string().uuid(),
});

const executeUpdateCameraRequester = withBeheerAction({
    actionName: 'beheer-camera.updateCameraRequester',
    feature: 'camera',
    requireLeader: true,
    leaderErrorMessage: CAMERA_MANAGE_FORBIDDEN,
    schema: updateCameraRequesterSchema,
    validationErrorMessage: 'Ongeldige invoer.',
    fallbackErrorMessage: GENERIC_ERROR,
    audit: {
        action: 'camera.request.requester_updated',
        failureAction: 'camera.request.requester_update_failed',
    },
    handler: async ({ requestId, userId }, ctx): Promise<Result> => {
        const [user, requestRows] = await Promise.all([
            db
                .select({ id: schema.directus_users.id })
                .from(schema.directus_users)
                .where(eq(schema.directus_users.id, userId))
                .limit(1),
            db
                .select({
                    id: schema.camera_requests.id,
                    event_name: schema.camera_requests.event_name,
                    requester_id: schema.camera_requests.requester_id,
                })
                .from(schema.camera_requests)
                .where(eq(schema.camera_requests.id, requestId))
                .limit(1),
        ]);

        if (user.length === 0) return { success: false, error: 'Lid niet gevonden.' };
        if (requestRows.length === 0) return { success: false, error: 'Aanvraag niet gevonden.' };

        ctx.setAudit({
            resource: { type: 'camera_request', id: requestId, label: requestRows[0].event_name },
            before: { requester_id: requestRows[0].requester_id },
            after: { requester_id: userId },
        });

        await db
            .update(schema.camera_requests)
            .set({ requester_id: userId, updated_at: new Date().toISOString() })
            .where(eq(schema.camera_requests.id, requestId));

        revalidate();
        return { success: true };
    },
});

/** De aanvrager van een aanvraag wijzigen (bijvoorbeeld na een import of een handmatig toegevoegde aanvraag). */
export async function updateCameraRequesterAction(requestId: string, userId: string): Promise<Result> {
    return executeUpdateCameraRequester({ requestId, userId });
}
