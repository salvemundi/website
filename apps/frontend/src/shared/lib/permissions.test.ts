import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { COMMITTEES } from '@salvemundi/validations/permissions';
import {
    canAccess,
    hasActiveCommitteeMembership,
    hasAnyBeheerAccess,
    isBoardMember,
    isCommitteeGroup,
    isTeamGroup,
    type Committee,
} from './permissions';

const KANDI_TEAM: Committee = {
    id: 301,
    name: 'Kandi-Bestuur | Salve Mundi',
    azure_group_id: COMMITTEES.KANDI,
    is_visible: false,
};

const COBO_TEAM: Committee = {
    id: 302,
    name: 'CoBo',
    azure_group_id: COMMITTEES.COBO,
    is_visible: false,
};

const ADVIESRAAD_TEAM: Committee = {
    id: 303,
    name: 'AdviesRaad | Salve Mundi',
    azure_group_id: 'd30a8bfc-7cb6-4619-ac59-fcb307bbe6d4',
    is_visible: false,
};

const VISIBLE_COMMITTEE: Committee = {
    id: 180,
    name: 'Introcommissie',
    azure_group_id: COMMITTEES.INTRO,
    is_visible: true,
};

void describe('permissions teams & KANDI behavior', () => {
    void it('plaatst KANDI met is_visible=false onder Teams maar behoudt volledige bestuursrechten en commissiekorting', () => {
        assert.equal(isTeamGroup(KANDI_TEAM), true);
        assert.equal(isCommitteeGroup(KANDI_TEAM), false);
        assert.equal(isBoardMember([KANDI_TEAM]), true);
        assert.equal(hasAnyBeheerAccess([KANDI_TEAM]), true);
        assert.equal(canAccess([KANDI_TEAM], 'commissies'), true);
        assert.equal(canAccess([KANDI_TEAM], 'leden'), true);
        assert.equal(hasActiveCommitteeMembership([KANDI_TEAM]), true);
    });

    void it('plaatst CoBo en overige verborgen teams onder Teams zonder commissiekorting', () => {
        assert.equal(isTeamGroup(COBO_TEAM), true);
        assert.equal(isTeamGroup(ADVIESRAAD_TEAM), true);
        assert.equal(hasActiveCommitteeMembership([COBO_TEAM]), false);
        assert.equal(hasActiveCommitteeMembership([ADVIESRAAD_TEAM]), false);
        assert.equal(hasActiveCommitteeMembership([VISIBLE_COMMITTEE]), true);
    });

    void it('geeft niet-FEATURE_ACCESS teams (zoals AdviesRaad) geen enkele beheer-toegang', () => {
        assert.equal(hasAnyBeheerAccess([ADVIESRAAD_TEAM]), false);
        assert.equal(canAccess([ADVIESRAAD_TEAM], 'commissies'), false);
        assert.equal(canAccess([ADVIESRAAD_TEAM], 'leden'), false);
        assert.equal(canAccess([COBO_TEAM], 'cobo'), true);
        assert.equal(canAccess([COBO_TEAM], 'leden'), false);
    });
});
