import { describe, expect, test } from 'bun:test';
import { canAccess, canManageCamera, type Committee } from '../apps/frontend/src/shared/lib/permissions';
import { COMMITTEES } from '../apps/frontend/src/shared/lib/permissions-config';

const makeCommittee = (
    azureGroupId: string,
    overrides: Partial<Committee> = {},
): Committee => ({
    id: 1,
    name: 'Test Group',
    azure_group_id: azureGroupId,
    is_leader: false,
    is_visible: false,
    ...overrides,
});

describe('Camera beheer rechten (canAccess & canManageCamera)', () => {
    test('Bestuur heeft toegang en bewerkrechten', () => {
        const committees = [makeCommittee(COMMITTEES.BESTUUR, { is_visible: true })];
        expect(canAccess(committees, 'camera')).toBe(true);
        expect(canManageCamera(committees)).toBe(true);
    });

    test('Kandidaatsbestuur heeft toegang en bewerkrechten', () => {
        const committees = [makeCommittee(COMMITTEES.KANDI, { is_visible: false })];
        expect(canAccess(committees, 'camera')).toBe(true);
        expect(canManageCamera(committees)).toBe(true);
    });

    test('ICT-commissie heeft toegang en bewerkrechten', () => {
        const committees = [makeCommittee(COMMITTEES.ICT, { is_visible: true })];
        expect(canAccess(committees, 'camera')).toBe(true);
        expect(canManageCamera(committees)).toBe(true);
    });

    test('Camera-teamleider (is_leader: true) heeft toegang en bewerkrechten', () => {
        const committees = [makeCommittee(COMMITTEES.CAMERA, { is_leader: true })];
        expect(canAccess(committees, 'camera')).toBe(true);
        expect(canManageCamera(committees)).toBe(true);
    });

    test('Regulier Camera-teamlid (is_leader: false) heeft alleen leesrechten', () => {
        const committees = [makeCommittee(COMMITTEES.CAMERA, { is_leader: false })];
        expect(canAccess(committees, 'camera')).toBe(true);
        expect(canManageCamera(committees)).toBe(false);
    });

    test('Mediacommissie (ook leider) en overige commissies hebben geen toegang', () => {
        const mediaLeader = [makeCommittee(COMMITTEES.MEDIA, { is_leader: true, is_visible: true })];
        const feestLeader = [makeCommittee(COMMITTEES.FEEST, { is_leader: true, is_visible: true })];

        expect(canAccess(mediaLeader, 'camera')).toBe(false);
        expect(canManageCamera(mediaLeader)).toBe(false);
        expect(canAccess(feestLeader, 'camera')).toBe(false);
        expect(canManageCamera(feestLeader)).toBe(false);
        expect(canAccess([], 'camera')).toBe(false);
        expect(canManageCamera(undefined)).toBe(false);
    });

    test('Gecombineerde lidmaatschappen: regulier Camera-lid + Bestuur of ICT behoudt bewerkrechten', () => {
        const cameraAndBoard = [
            makeCommittee(COMMITTEES.CAMERA, { is_leader: false }),
            makeCommittee(COMMITTEES.BESTUUR, { is_visible: true, is_leader: false }),
        ];
        const cameraAndIct = [
            makeCommittee(COMMITTEES.CAMERA, { is_leader: false }),
            makeCommittee(COMMITTEES.ICT, { is_visible: true, is_leader: false }),
        ];
        const cameraAndOtherLeader = [
            makeCommittee(COMMITTEES.CAMERA, { is_leader: false }),
            makeCommittee(COMMITTEES.FEEST, { is_visible: true, is_leader: true }),
        ];

        expect(canManageCamera(cameraAndBoard)).toBe(true);
        expect(canManageCamera(cameraAndIct)).toBe(true);
        expect(canAccess(cameraAndOtherLeader, 'camera')).toBe(true);
        expect(canManageCamera(cameraAndOtherLeader)).toBe(false);
    });
});
