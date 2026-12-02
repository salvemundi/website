import { describe, expect, it } from 'bun:test';
import { desiredWhitelistEntry, isMembershipActive, planWhitelistOps } from '../src/services/mc-whitelist/mc-whitelist-plan.js';

const TODAY = '2026-11-29';

describe('isMembershipActive', () => {
    it('is active until and including the expiry date', () => {
        expect(isMembershipActive({ membership_expiry: '2026-11-29' }, TODAY)).toBe(true);
        expect(isMembershipActive({ membership_expiry: '2027-09-01' }, TODAY)).toBe(true);
        expect(isMembershipActive({ membership_expiry: '2026-11-28' }, TODAY)).toBe(false);
    });

    it('is inactive without an expiry date or with a blocking status', () => {
        expect(isMembershipActive({ membership_expiry: null }, TODAY)).toBe(false);
        expect(isMembershipActive({ membership_expiry: '2027-09-01', membership_status: 'Suspended' }, TODAY)).toBe(false);
        expect(isMembershipActive({ membership_expiry: '2027-09-01', membership_status: 'banned' }, TODAY)).toBe(false);
        expect(isMembershipActive({ membership_expiry: '2027-09-01', membership_status: 'active' }, TODAY)).toBe(true);
    });
});

describe('desiredWhitelistEntry', () => {
    it('has no entry without a Minecraft name', () => {
        expect(desiredWhitelistEntry({ minecraft_username: null, membership_expiry: '2027-09-01' }, TODAY)).toBeNull();
        expect(desiredWhitelistEntry({ minecraft_username: '', membership_expiry: '2027-09-01' }, TODAY)).toBeNull();
    });

    it('lists the name only with a valid membership', () => {
        expect(desiredWhitelistEntry({ minecraft_username: 'Steve', membership_expiry: '2027-09-01' }, TODAY)).toEqual({ name: 'Steve', listed: true });
        expect(desiredWhitelistEntry({ minecraft_username: 'Steve', membership_expiry: '2025-09-01' }, TODAY)).toEqual({ name: 'Steve', listed: false });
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
