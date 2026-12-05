export const MEMBERSHIP_STATUSES = ['none', 'active', 'expired'] as const;
export type MembershipStatus = (typeof MEMBERSHIP_STATUSES)[number];

export interface MembershipSubject {
    membership_status?: string | null;
    membership_expiry?: string | Date | null;
}

function toIsoDateString(value: string | Date | null | undefined): string | null {
    if (!value) return null;
    if (value instanceof Date) {
        if (Number.isNaN(value.getTime())) return null;
        const year = value.getFullYear();
        const month = String(value.getMonth() + 1).padStart(2, '0');
        const day = String(value.getDate()).padStart(2, '0');
        return `${year}-${month}-${day}`;
    }

    const trimmed = value.trim();
    if (!trimmed) return null;
    if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) {
        return trimmed.slice(0, 10);
    }

    const parsed = new Date(trimmed);
    if (Number.isNaN(parsed.getTime())) return null;
    const year = parsed.getFullYear();
    const month = String(parsed.getMonth() + 1).padStart(2, '0');
    const day = String(parsed.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}

export function isActiveMember(
    member: MembershipSubject | null | undefined,
    today?: string | Date
): boolean {
    if (!member) return false;
    if (member.membership_status?.toLowerCase() !== 'active') return false;

    const expiryDateStr = toIsoDateString(member.membership_expiry);
    if (!expiryDateStr) return false;

    const todayStr = toIsoDateString(today ?? new Date());
    if (!todayStr) return false;

    return expiryDateStr >= todayStr;
}
