type WhitelistAction = 'add' | 'remove';

/** A Minecraft name and whether it should be (or was last synced as) on the whitelist. */
export interface WhitelistEntry {
    name: string;
    listed: boolean;
}

export interface WhitelistOp {
    action: WhitelistAction;
    name: string;
}

export interface MembershipFields {
    membership_expiry?: string | null;
    membership_status?: string | null;
}

const INACTIVE_MEMBERSHIP_STATUSES = ['suspended', 'cancelled', 'banned'];

/**
 * Same rule as isMembershipActive() in apps/frontend/src/lib/leden/leden-utils.ts; keep the two in sync.
 * `today` is a YYYY-MM-DD date string.
 */
export function isMembershipActive(member: MembershipFields, today: string): boolean {
    if (!member.membership_expiry) return false;
    if (member.membership_status && INACTIVE_MEMBERSHIP_STATUSES.includes(member.membership_status.toLowerCase())) {
        return false;
    }
    return member.membership_expiry.slice(0, 10) >= today;
}

export function desiredWhitelistEntry(
    member: MembershipFields & { minecraft_username?: string | null },
    today: string
): WhitelistEntry | null {
    if (!member.minecraft_username) return null;
    return { name: member.minecraft_username, listed: isMembershipActive(member, today) };
}

/**
 * Works out which webhook calls move a user from the last synced state to the desired state.
 * A member with a name but without a valid membership gets an explicit `remove`, so the first run
 * also cleans up names that were whitelisted before this job existed.
 */
export function planWhitelistOps(stored: WhitelistEntry | null, desired: WhitelistEntry | null): WhitelistOp[] {
    const ops: WhitelistOp[] = [];

    const stillListedUnderSameName = desired?.listed === true && desired.name === stored?.name;
    if (stored?.listed && !stillListedUnderSameName) {
        ops.push({ action: 'remove', name: stored.name });
    }

    const unchanged = stored !== null && desired !== null && stored.name === desired.name && stored.listed === desired.listed;
    if (desired && !unchanged) {
        const op: WhitelistOp = { action: desired.listed ? 'add' : 'remove', name: desired.name };
        if (!ops.some((existing) => existing.action === op.action && existing.name === op.name)) {
            ops.push(op);
        }
    }

    return ops;
}
