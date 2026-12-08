import { z } from 'zod';

export const CAMERA_REQUEST_STATUSES = ['requested', 'approved', 'rejected', 'cancelled'] as const;
export type CameraRequestStatus = (typeof CAMERA_REQUEST_STATUSES)[number];

export const CAMERA_PHOTO_STATUSES = ['not_started', 'editing', 'done'] as const;
export type CameraPhotoStatus = (typeof CAMERA_PHOTO_STATUSES)[number];
export const CAMERA_PHOTO_STATUS_LABEL: Record<CameraPhotoStatus, string> = {
    not_started: 'Nog niet begonnen',
    editing: 'Aan het editen',
    done: 'Klaar',
};

const dateString = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Vul een geldige datum in');

// Tijd is optioneel: lege invoer wordt null (dan geldt de hele dag).
const optionalTime = z
    .string()
    .trim()
    .transform((v) => (v === '' ? null : v.slice(0, 5)))
    .nullish()
    .transform((v) => v ?? null)
    .refine((v) => v === null || /^([01]\d|2[0-3]):[0-5]\d$/.test(v), 'Vul een geldige tijd in');

const optionalText = (max: number) =>
    z
        .string()
        .trim()
        .max(max, `Maximaal ${max} tekens`)
        .transform((v) => (v === '' ? null : v))
        .nullish()
        .transform((v) => v ?? null);

const optionalUuid = z
    .string()
    .uuid()
    .nullish()
    .or(z.literal('').transform(() => null))
    .transform((v) => v ?? null);

function validateCameraPeriod(
    v: { start_date: string; start_time: string | null; end_date: string; end_time: string | null },
    ctx: z.RefinementCtx,
): void {
    if (v.end_date < v.start_date) {
        ctx.addIssue({ code: 'custom', path: ['end_date'], message: 'De einddatum mag niet voor de startdatum liggen' });
        return;
    }
    if (v.start_date === v.end_date && v.start_time && v.end_time && v.end_time <= v.start_time) {
        ctx.addIssue({ code: 'custom', path: ['end_time'], message: 'De eindtijd moet na de starttijd liggen' });
    }
}

export const createCameraRequestSchema = z
    .object({
        // Optioneel: een activiteit van de website. Zonder koppeling is event_name verplicht.
        event_id: z.coerce.number().int().positive().nullish().transform((v) => v ?? null),
        event_name: z.string().trim().min(1, 'Vul de naam van de activiteit in').max(255, 'Maximaal 255 tekens'),
        start_date: dateString,
        start_time: optionalTime,
        end_date: dateString,
        end_time: optionalTime,
        proposed_photographer_user_id: optionalUuid,
        note: optionalText(500),
    })
    .superRefine(validateCameraPeriod);

export type CreateCameraRequestInput = z.output<typeof createCameraRequestSchema>;

export const SCHEDULE_CAMERA_STATUSES = ['approved', 'requested'] as const;
export type ScheduleCameraStatus = (typeof SCHEDULE_CAMERA_STATUSES)[number];

export const scheduleCameraRequestSchema = z
    .object({
        event_id: z.coerce.number().int().positive().nullish().transform((v) => v ?? null),
        event_name: z.string().trim().min(1, 'Vul de naam van de activiteit in').max(255, 'Maximaal 255 tekens'),
        start_date: dateString,
        start_time: optionalTime,
        end_date: dateString,
        end_time: optionalTime,
        requester_id: optionalUuid,
        assigned_photographer_user_id: optionalUuid,
        note_admin: optionalText(500),
        status: z.enum(SCHEDULE_CAMERA_STATUSES).default('approved'),
    })
    .superRefine(validateCameraPeriod);

export type ScheduleCameraRequestInput = z.output<typeof scheduleCameraRequestSchema>;

export const CAMERA_SCHEDULE_EVENT_SOURCES = ['event', 'trip', 'pub_crawl', 'intro'] as const;
export type CameraScheduleEventSource = (typeof CAMERA_SCHEDULE_EVENT_SOURCES)[number];

export interface CameraScheduleEventOption {
    /** Unieke sleutel voor de dropdown (bijv. 'event:42', 'trip:3', 'pub_crawl:5', 'intro:12'). */
    key: string;
    source: CameraScheduleEventSource;
    /** Alleen gevuld voor reguliere activiteiten (`events.id`); overige bronnen hebben geen FK-kolom. */
    event_id: number | null;
    name: string;
    start_date: string;
    start_time: string | null;
    end_date: string;
    end_time: string | null;
    status: string | null;
}

export interface CameraEventOption {
    id: number;
    name: string;
    start_date: string;
    start_time: string | null;
    end_date: string;
    end_time: string | null;
    committee_id: number | null;
    /** Alleen 'draft' (concept) en 'scheduled' wijken af van gepubliceerd. */
    status: string | null;
    /** Gevuld als er al een openstaande of goedgekeurde camera-aanvraag aan deze activiteit hangt. */
    existing_request_status?: 'requested' | 'approved' | null;
}

export interface CameraCommitteeOption {
    id: number;
    name: string;
}

export interface CameraPhotographerOption {
    id: string;
    name: string;
}

export interface CameraRequestSummary {
    id: string;
    event_name: string;
    start_date: string;
    start_time: string | null;
    end_date: string;
    end_time: string | null;
    status: CameraRequestStatus;
    photo_status: CameraPhotoStatus;
    proposed_photographer_name: string | null;
    assigned_photographer_name: string | null;
    note_admin: string | null;
}

// ---- Beheer ----

export const saveCameraRequestSchema = z
    .object({
        id: z.string().uuid(),
        status: z.enum(CAMERA_REQUEST_STATUSES),
        photo_status: z.enum(CAMERA_PHOTO_STATUSES).default('not_started'),
        assigned_photographer_user_id: optionalUuid,
        note_admin: optionalText(500),
        // Optionele velden voor volledig bewerken van activiteit, periode en aanvrager.
        event_id: z.coerce.number().int().positive().nullish(),
        event_name: z.string().trim().min(1, 'Vul de naam van de activiteit in').max(255, 'Maximaal 255 tekens').optional(),
        start_date: dateString.optional(),
        start_time: optionalTime.optional(),
        end_date: dateString.optional(),
        end_time: optionalTime.optional(),
        requester_id: z.string().uuid().optional(),
    })
    .superRefine((v, ctx) => {
        if (v.start_date && v.end_date) {
            validateCameraPeriod(
                {
                    start_date: v.start_date,
                    start_time: v.start_time ?? null,
                    end_date: v.end_date,
                    end_time: v.end_time ?? null,
                },
                ctx,
            );
        }
    });
export type SaveCameraRequestInput = z.output<typeof saveCameraRequestSchema>;

export interface CameraBeheerRequest extends CameraRequestSummary {
    event_id: number | null;
    requester_id: string;
    requester_name: string;
    requester_email: string | null;
    note: string | null;
    proposed_photographer_user_id: string | null;
    assigned_photographer_user_id: string | null;
    /** Overlapt met een andere actieve (aangevraagd/goedgekeurd) aanvraag. */
    overlap: boolean;
    /** Omschrijving van de aanvragen waarmee deze overlapt (voor de tooltip). */
    overlaps_with: string[];
    created_at: string | null;
}

export interface CameraMemberOption {
    id: string;
    name: string;
}

// ---- Uitleenlog ----

export const CAMERA_CHECKLIST_ITEMS = [
    { key: 'camera', label: 'Camera' },
    { key: 'lens', label: 'Lens' },
    { key: 'flash', label: 'Flitser' },
    { key: 'battery', label: 'Accu' },
    { key: 'card', label: 'Geheugenkaart' },
] as const;

export type CameraChecklistKey = (typeof CAMERA_CHECKLIST_ITEMS)[number]['key'];
export type CameraChecklist = Record<CameraChecklistKey, boolean>;

const checklistSchema = z.object({
    camera: z.boolean(),
    lens: z.boolean(),
    flash: z.boolean(),
    battery: z.boolean(),
    card: z.boolean(),
});

export const handoutCameraSchema = z.object({
    request_id: z.string().uuid(),
    checklist: checklistSchema,
    note: optionalText(500),
});
export type HandoutCameraInput = z.output<typeof handoutCameraSchema>;

export const returnCameraSchema = z.object({
    id: z.string().uuid(),
    returned_on: dateString,
    condition: optionalText(500),
});
export type ReturnCameraInput = z.output<typeof returnCameraSchema>;

export interface CameraBeheerLoan {
    id: string;
    request_id: string;
    borrower_name: string;
    event_name: string;
    photographer_name: string | null;
    start_date: string;
    agreed_end_date: string;
    handed_out_at: string;
    returned_on: string | null;
    checklist: CameraChecklist;
    complete: boolean;
    handout_note: string | null;
    condition_on_return: string | null;
    days_late: number;
}
