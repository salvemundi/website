import 'server-only';
import { canAccess, type Committee } from '@/shared/lib/permissions';

export interface ActivityCommitteeCheckOptions {
    requireLeader?: boolean;
}

/**
 * Pure BOLA check: returns true if `userCommittees` has full committee-management access
 * (Board/Kandi/ICT) or owns `targetCommitteeId` (and is leader of it when `requireLeader` is true).
 */
export function hasActivityCommitteeAccess(
    userCommittees: Committee[] | undefined | null,
    targetCommitteeId: number | string | null | undefined,
    options?: ActivityCommitteeCheckOptions
): boolean {
    if (!Array.isArray(userCommittees) || userCommittees.length === 0) {
        return false;
    }

    if (canAccess(userCommittees, 'commissies')) {
        return true;
    }

    const numericTarget = Number(targetCommitteeId);
    if (!Number.isInteger(numericTarget) || numericTarget <= 0) {
        return false;
    }

    return userCommittees.some(
        (c) => Number(c.id) === numericTarget && (!options?.requireLeader || Boolean(c.is_leader))
    );
}

/**
 * Pure BOLA check for event signup mutations: verifies the signup exists and belongs to `expectedEventId`.
 */
export function isSignupScopedToEvent(
    signup: { event_id?: number | string | null } | null | undefined,
    expectedEventId: number
): boolean {
    if (!signup || !Number.isInteger(expectedEventId) || expectedEventId <= 0) {
        return false;
    }
    return Number(signup.event_id) === expectedEventId;
}
