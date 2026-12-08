import { describe, expect, it } from 'bun:test';
import { isActiveMember } from '@salvemundi/validations';
import { desiredWhitelistEntry, planWhitelistOps } from '../src/services/mc-whitelist/mc-whitelist-plan.js';

const TODAY = '2026-11-29';

describe('isActiveMember', () => {
    it('is active until and including the expiry date when status is active', () => {
        expect(isActiveMember({ membership_status: 'active', membership_expiry: '2026-11-29' }, TODAY)).toBe(true);
        expect(isActiveMember({ membership_status: 'active', membership_expiry: '2027-09-01' }, TODAY)).toBe(true);
        expect(isActiveMember({ membership_status: 'active', membership_expiry: '2026-11-28' }, TODAY)).toBe(false);
    });

    it('is inactive without an expiry date or when status is not active', () => {
        expect(isActiveMember({ membership_status: 'active', membership_expiry: null }, TODAY)).toBe(false);
        expect(isActiveMember({ membership_status: 'expired', membership_expiry: '2027-09-01' }, TODAY)).toBe(false);
        expect(isActiveMember({ membership_status: 'none', membership_expiry: '2027-09-01' }, TODAY)).toBe(false);
        expect(isActiveMember({ membership_expiry: '2027-09-01' }, TODAY)).toBe(false);
    });
});

describe('desiredWhitelistEntry', () => {
    it('has no entry without a Minecraft name', () => {
        expect(desiredWhitelistEntry({ minecraft_username: null, membership_status: 'active', membership_expiry: '2027-09-01' }, TODAY)).toBeNull();
        expect(desiredWhitelistEntry({ minecraft_username: '', membership_status: 'active', membership_expiry: '2027-09-01' }, TODAY)).toBeNull();
    });

    it('lists the name only with a valid membership', () => {
        expect(desiredWhitelistEntry({ minecraft_username: 'Steve', membership_status: 'active', membership_expiry: '2027-09-01' }, TODAY)).toEqual({ name: 'Steve', listed: true });
        expect(desiredWhitelistEntry({ minecraft_username: 'Steve', membership_status: 'active', membership_expiry: '2025-09-01' }, TODAY)).toEqual({ name: 'Steve', listed: false });
        expect(desiredWhitelistEntry({ minecraft_username: 'Steve', membership_status: 'expired', membership_expiry: '2027-09-01' }, TODAY)).toEqual({ name: 'Steve', listed: false });
    });
});

describe('planWhitelistOps', () => {
    const listed = (name: string) => ({ name, listed: true });
    const unlisted = (name: string) => ({ name, listed: false });

    it('backfills: adds active members and removes expired members that were never synced', () => {
        expect(planWhitelistOps(null, listed('Steve'))).toEqual([{ action: 'add', name: 'Steve' }]);
        expect(planWhitelistOps(null, unlisted('Steve'))).toEqual([{ action: 'remove', name: 'Steve' }]);
    });

    it('does nothing when nothing changed', () => {
        expect(planWhitelistOps(listed('Steve'), listed('Steve'))).toEqual([]);
        expect(planWhitelistOps(unlisted('Steve'), unlisted('Steve'))).toEqual([]);
        expect(planWhitelistOps(null, null)).toEqual([]);
    });

    it('removes a member whose membership expired, once', () => {
        expect(planWhitelistOps(listed('Steve'), unlisted('Steve'))).toEqual([{ action: 'remove', name: 'Steve' }]);
    });

    it('adds a member again after renewal', () => {
        expect(planWhitelistOps(unlisted('Steve'), listed('Steve'))).toEqual([{ action: 'add', name: 'Steve' }]);
    });

    it('removes the old name and adds the new one on a rename', () => {
        expect(planWhitelistOps(listed('Steve'), listed('Alex'))).toEqual([
            { action: 'remove', name: 'Steve' },
            { action: 'add', name: 'Alex' },
        ]);
    });

    it('removes the name when it was cleared or the account was deleted', () => {
        expect(planWhitelistOps(listed('Steve'), null)).toEqual([{ action: 'remove', name: 'Steve' }]);
        expect(planWhitelistOps(unlisted('Steve'), null)).toEqual([]);
    });
});
