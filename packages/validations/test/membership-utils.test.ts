import { describe, expect, it } from 'bun:test';
import { isActiveMember } from '../src/utils/membership-utils';

const TODAY = '2026-12-05';

describe('isActiveMember', () => {
    it('returns true when status is active and expiry is today or in the future', () => {
        expect(isActiveMember({ membership_status: 'active', membership_expiry: '2026-12-05' }, TODAY)).toBe(true);
        expect(isActiveMember({ membership_status: 'active', membership_expiry: '2026-12-06' }, TODAY)).toBe(true);
        expect(isActiveMember({ membership_status: 'ACTIVE', membership_expiry: '2027-09-01T00:00:00.000Z' }, TODAY)).toBe(true);
        expect(isActiveMember({ membership_status: 'active', membership_expiry: new Date(2026, 11, 5) }, TODAY)).toBe(true);
    });

    it('returns false when expiry is in the past or missing', () => {
        expect(isActiveMember({ membership_status: 'active', membership_expiry: '2026-12-04' }, TODAY)).toBe(false);
        expect(isActiveMember({ membership_status: 'active', membership_expiry: null }, TODAY)).toBe(false);
        expect(isActiveMember({ membership_status: 'active', membership_expiry: undefined }, TODAY)).toBe(false);
        expect(isActiveMember({ membership_status: 'active', membership_expiry: '' }, TODAY)).toBe(false);
    });

    it('returns false when status is not active or subject is missing', () => {
        expect(isActiveMember({ membership_status: 'expired', membership_expiry: '2027-09-01' }, TODAY)).toBe(false);
        expect(isActiveMember({ membership_status: 'none', membership_expiry: '2027-09-01' }, TODAY)).toBe(false);
        expect(isActiveMember({ membership_expiry: '2027-09-01' }, TODAY)).toBe(false);
        expect(isActiveMember(null, TODAY)).toBe(false);
        expect(isActiveMember(undefined, TODAY)).toBe(false);
    });
});
