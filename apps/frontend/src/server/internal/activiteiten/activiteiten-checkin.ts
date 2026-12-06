export interface ToggleCheckInInput {
    signupId: number;
    eventId: number;
    checkedIn: boolean;
}

export interface ToggleCheckInSignupRecord {
    id: number;
    event_id: number;
    participant_name: string | null;
    checked_in: boolean | null;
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
