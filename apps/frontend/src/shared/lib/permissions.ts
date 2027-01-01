import { BOARD_GROUP_IDS, BeheerFeature, FEATURE_ACCESS, COMMITTEES, TEAM_GROUP_IDS } from '@salvemundi/validations/permissions';

export interface Committee {
    id: number | string;
    name: string;
    azure_group_id?: string | null | undefined;
    is_leader?: boolean | null;
    is_visible?: boolean | null | undefined;
}

export function isBoardGroupId(azureGroupId: string | null | undefined): boolean {
    return Boolean(azureGroupId && BOARD_GROUP_IDS.includes(azureGroupId));
}

export function isIctMember(committees: Pick<Committee, 'azure_group_id'>[] | undefined | null): boolean {
    if (!Array.isArray(committees)) return false;
    return committees.some(c => c.azure_group_id === COMMITTEES.ICT);
}

export function isBoardMember(committees: Pick<Committee, 'azure_group_id'>[] | undefined | null): boolean {
    if (!Array.isArray(committees)) return false;
    return committees.some(c => isBoardGroupId(c.azure_group_id));
}

export function isTeamGroup(committee: Pick<Committee, 'is_visible' | 'azure_group_id'>): boolean {
    if (committee.azure_group_id && TEAM_GROUP_IDS.includes(committee.azure_group_id)) {
        return true;
    }
    if (typeof committee.is_visible === 'boolean') {
        return !committee.is_visible;
    }
    return false;
}

export function isCommitteeGroup(committee: Pick<Committee, 'is_visible' | 'azure_group_id'>): boolean {
    return !isTeamGroup(committee);
}

export function hasActiveCommitteeMembership(
    committees: Pick<Committee, 'is_visible' | 'azure_group_id'>[] | undefined | null
): boolean {
    if (!Array.isArray(committees)) return false;
    return committees.some((c) => isCommitteeGroup(c) || isBoardGroupId(c.azure_group_id));
}

const featureAccessMap = new Map<string, readonly string[]>(Object.entries(FEATURE_ACCESS));

export function canAccess(committees: Committee[] | undefined, feature: BeheerFeature): boolean {
    if (!committees) return false;
    if (isIctMember(committees)) return true;

    const allowed = featureAccessMap.get(feature);
    if (!allowed) return false;

    return committees.some(c => Boolean(c.azure_group_id && allowed.includes(c.azure_group_id)));
}

export function hasAnyBeheerAccess(committees: Committee[] | undefined | null): boolean {
    if (!Array.isArray(committees) || committees.length === 0) return false;
    if (isIctMember(committees)) return true;

    const features = Object.keys(FEATURE_ACCESS) as BeheerFeature[];
    return features.some(feature => canAccess(committees, feature));
}

export function checkFeatureAccess(committees: Committee[] | undefined, feature: BeheerFeature): { hasAccess: boolean; isLeader: boolean } {
    if (!committees) return { hasAccess: false, isLeader: false };

    if (isIctMember(committees)) {
        return { hasAccess: true, isLeader: true };
    }

    const hasAccess = canAccess(committees, feature);
    if (!hasAccess) return { hasAccess: false, isLeader: false };

    const allowed = featureAccessMap.get(feature) || [];
    const isBoardWithAccess = committees.some(c => Boolean(c.azure_group_id && isBoardGroupId(c.azure_group_id) && allowed.includes(c.azure_group_id)));
    const isLeaderOfAllowedCommittee = committees.some(c => Boolean(c.is_leader && c.azure_group_id && allowed.includes(c.azure_group_id)));

    const isLeader = isBoardWithAccess || isLeaderOfAllowedCommittee;

    return { hasAccess, isLeader };
}

export function canToggleBeheerVisibility(committees: Committee[] | undefined, feature: BeheerFeature): boolean {
    const { hasAccess, isLeader } = checkFeatureAccess(committees, feature);
    if (!hasAccess) return false;
    return isLeader || isIctMember(committees) || isBoardMember(committees);
}

export interface ExportFeatureOptions {
    resourceCommitteeId?: number | string | null;
}

export function canExportFeature(
    committees: Committee[] | undefined | null,
    feature: BeheerFeature,
    options?: ExportFeatureOptions
): boolean {
    if (!Array.isArray(committees) || committees.length === 0) return false;
    if (isIctMember(committees)) return true;

    const allowed = featureAccessMap.get(feature);
    if (!allowed) return false;

    const isBoardWithAccess = committees.some((c) =>
        Boolean(c.azure_group_id && isBoardGroupId(c.azure_group_id) && allowed.includes(c.azure_group_id))
    );
    if (isBoardWithAccess) return true;

    if (options && 'resourceCommitteeId' in options) {
        const numericResourceCommitteeId = Number(options.resourceCommitteeId);
        if (!Number.isInteger(numericResourceCommitteeId) || numericResourceCommitteeId <= 0) {
            return false;
        }

        return committees.some((c) =>
            Boolean(
                c.is_leader &&
                    c.azure_group_id &&
                    allowed.includes(c.azure_group_id) &&
                    Number(c.id) === numericResourceCommitteeId
            )
        );
    }

    return committees.some((c) =>
        Boolean(c.is_leader && c.azure_group_id && allowed.includes(c.azure_group_id))
    );
}

export function canManageCamera(committees: Committee[] | undefined): boolean {
    return checkFeatureAccess(committees, 'camera').isLeader;
}

export function hasPermission(committees: Committee[] | undefined, feature: BeheerFeature): boolean {
    return canAccess(committees, feature);
}

export function getPermissions(committees: Committee[] = []): string[] {
    const safeCommittees = committees;
    const isICT = isIctMember(safeCommittees);
    const isBoard = isBoardMember(safeCommittees);
    const isLeader = isICT || isBoard || safeCommittees.some(c => isCommitteeGroup(c) && Boolean(c.is_leader));
    const permissions: string[] = [];
    const features = Object.keys(FEATURE_ACCESS) as BeheerFeature[];

    for (const feature of features) {
        if (canAccess(safeCommittees, feature)) {
            permissions.push(feature);
        }
    }

    if (checkFeatureAccess(safeCommittees, 'activiteiten').isLeader) {
        permissions.push('activiteiten:edit');
    }

    if (checkFeatureAccess(safeCommittees, 'vacatures').isLeader) {
        permissions.push('vacatures:edit');
    }

    if (isICT) permissions.push('ict');
    if (isLeader) permissions.push('leader');

    return permissions;
}