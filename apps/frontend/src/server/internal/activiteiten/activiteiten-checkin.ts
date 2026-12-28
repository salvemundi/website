import { randomUUID } from 'node:crypto';

export function generateActivityQrToken(eventId: number): string {
    return `r-${eventId}-${randomUUID()}`;
}

export interface ToggleCheckInInput {
    signupId: number;
    eventId: number;
    checkedIn: boolean;
}

export interface ToggleCheckInSignupRecord {
    id: number;
    event_id: number;
    participant_name: string | null;
    payment_status: string | null;
    checked_in: boolean | null;
}

export function canTogglePaidCheckIn(paymentStatus: string | null | undefined, checkedIn: boolean): boolean {
    return !checkedIn || paymentStatus === 'paid';
}

export function maskActivityQrToken(paymentStatus: string | null | undefined, qrToken: string | null | undefined): string {
    return paymentStatus === 'paid' ? qrToken || '' : '';
}

export interface ToggleCheckInAuditPayload {
    resource: { type: 'event_signup'; id: string; label: string };
    before: { checked_in: boolean };
    after: { checked_in: boolean };
    metadata: { event_id: number };
}

export interface ToggleCheckInDeps {
    verifyBola: (eventId: number) => Promise<void>;
    findSignupById: (signupId: number) => Promise<ToggleCheckInSignupRecord | null>;
    updateSignupCheckIn: (
        signupId: number,
        eventId: number,
        payload: { checked_in: boolean; checked_in_at: string | null }
    ) => Promise<boolean>;
    revalidate: (eventId: number) => void;
    setAudit: (data: ToggleCheckInAuditPayload) => void;
    now?: () => Date;
}

export type ToggleCheckInResult =
    | { success: true; checkedIn: boolean; checkedInAt: string | null }
    | { success: false; error: string };

export async function performToggleCheckIn(
    { signupId, eventId, checkedIn }: ToggleCheckInInput,
    deps: ToggleCheckInDeps
): Promise<ToggleCheckInResult> {
    try {
        await deps.verifyBola(eventId);
    } catch (error) {
        return { success: false, error: error instanceof Error ? error.message : 'Unauthorized' };
    }

    const existing = await deps.findSignupById(signupId);
    if (!existing || Number(existing.event_id) !== eventId) {
        return { success: false, error: 'Aanmelding niet gevonden voor deze activiteit.' };
    }

    if (!canTogglePaidCheckIn(existing.payment_status, checkedIn)) {
        return { success: false, error: 'Deze aanmelding is niet betaald en kan niet worden ingecheckt.' };
    }

    const signupLabel = existing.participant_name || `Aanmelding #${signupId}`;
    const previousCheckedIn = Boolean(existing.checked_in);

    deps.setAudit({
        resource: { type: 'event_signup', id: String(signupId), label: signupLabel },
        before: { checked_in: previousCheckedIn },
        after: { checked_in: checkedIn },
        metadata: { event_id: eventId },
    });

    const checkedInAt = checkedIn ? (deps.now?.() ?? new Date()).toISOString() : null;
    const updated = await deps.updateSignupCheckIn(signupId, eventId, {
        checked_in: checkedIn,
        checked_in_at: checkedInAt,
    });

    if (!updated) {
        return { success: false, error: 'Check-in status kon niet worden bijgewerkt.' };
    }

    deps.revalidate(eventId);
    return { success: true, checkedIn, checkedInAt };
}

export interface ScannedSignupInfo {
    id: number;
    participant_name: string;
    participant_email: string;
    checked_in: boolean;
    checked_in_at: string | null;
    qr_token: string | null;
}

export interface ScanEventTicketRow {
    id: number;
    event_id: number;
    participant_name: string | null;
    participant_email: string | null;
    payment_status: string | null;
    checked_in: boolean | null;
    checked_in_at: string | null;
    qr_token: string | null;
}

export interface ScanEventTicketAuditPayload {
    resource: { type: 'event_signup'; id: string; label: string };
    before: { checked_in: boolean };
    after: { checked_in: boolean };
    metadata: { event_id: number; already_checked_in: boolean };
}

export interface ScanEventTicketDeps {
    verifyBola: (eventId: number) => Promise<void>;
    scanInTransaction: (
        eventId: number,
        trimmedToken: string,
        nowIso: string
    ) => Promise<
        | { outcome: 'not_found' }
        | { outcome: 'unpaid'; row: ScanEventTicketRow }
        | { outcome: 'already_checked_in'; row: ScanEventTicketRow }
        | { outcome: 'checked_in'; row: ScanEventTicketRow }
    >;
    revalidate: (eventId: number) => void;
    setAudit: (data: ScanEventTicketAuditPayload) => void;
    now?: () => Date;
}

export type ScanEventTicketResult =
    | {
        success: true;
        status: 'checked_in' | 'already_checked_in';
        message: string;
        signup: ScannedSignupInfo;
    }
    | {
        success: false;
        status?: 'unpaid' | 'not_found' | 'invalid' | 'error';
        error: string;
        signup?: ScannedSignupInfo;
    };

function toScannedSignupInfo(row: ScanEventTicketRow, checkedInOverride?: boolean, checkedInAtOverride?: string | null): ScannedSignupInfo {
    return {
        id: Number(row.id),
        participant_name: row.participant_name || 'Onbekend',
        participant_email: row.participant_email || 'Geen e-mail',
        checked_in: checkedInOverride ?? Boolean(row.checked_in),
        checked_in_at: checkedInAtOverride !== undefined ? checkedInAtOverride : (row.checked_in_at ?? null),
        qr_token: row.qr_token ?? null,
    };
}

export async function performScanEventTicket(
    { eventId, token }: { eventId: number; token: string },
    deps: ScanEventTicketDeps
): Promise<ScanEventTicketResult> {
    const trimmedToken = token.trim();
    if (!trimmedToken || trimmedToken.length > 500) {
        return { success: false, status: 'invalid', error: 'Ongeldige QR-code.' };
    }

    try {
        await deps.verifyBola(eventId);
    } catch (error) {
        return { success: false, status: 'error', error: error instanceof Error ? error.message : 'Unauthorized' };
    }

    const nowIso = (deps.now?.() ?? new Date()).toISOString();
    const txResult = await deps.scanInTransaction(eventId, trimmedToken, nowIso);

    if (txResult.outcome === 'not_found') {
        return { success: false, status: 'not_found', error: 'QR-code hoort niet bij deze activiteit.' };
    }

    const name = txResult.row.participant_name || `Aanmelding #${txResult.row.id}`;

    if (txResult.outcome === 'unpaid') {
        return {
            success: false,
            status: 'unpaid',
            error: `${name} heeft nog niet betaald.`,
            signup: toScannedSignupInfo(txResult.row),
        };
    }

    const alreadyCheckedIn = txResult.outcome === 'already_checked_in';
    const checkedInAt = alreadyCheckedIn ? (txResult.row.checked_in_at ?? null) : nowIso;

    deps.setAudit({
        resource: { type: 'event_signup', id: String(txResult.row.id), label: name },
        before: { checked_in: alreadyCheckedIn },
        after: { checked_in: true },
        metadata: { event_id: eventId, already_checked_in: alreadyCheckedIn },
    });

    if (!alreadyCheckedIn) {
        deps.revalidate(eventId);
    }

    return {
        success: true,
        status: alreadyCheckedIn ? 'already_checked_in' : 'checked_in',
        message: alreadyCheckedIn
            ? `${name} is al ingecheckt.`
            : `${name} succesvol ingecheckt!`,
        signup: toScannedSignupInfo(txResult.row, true, checkedInAt),
    };
}
