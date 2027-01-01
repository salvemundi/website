import { redactString } from '@salvemundi/logging/sanitizer';

export type AzureGroupMembershipAction = 'add' | 'remove';

export interface AzureGroupMembershipRequest {
    path: string;
    init: RequestInit;
}

export type AzureServiceFetchOutcome =
    | { ok: true; response: Response }
    | { ok: false; userMessage: string };

export interface AzureHttpErrorInfo {
    status: number;
    action: AzureGroupMembershipAction;
    reason: string;
}

export type AzureGroupMembershipResult =
    | { ok: true }
    | { ok: false; error: string; responseError: string };

export const LAST_AZURE_GROUP_OWNER_ERROR_MESSAGE =
    'Deze gebruiker is de laatste eigenaar van deze Azure-groep. Wijs eerst een andere leider aan voordat je deze gebruiker verwijdert.';

export function isLastAzureGroupOwnerError(reason: string): boolean {
    return /must have at least one owner/i.test(reason);
}

function buildAzureGroupOwnerRemovalRequest(
    azureGroupId: string,
    userId: string
): AzureGroupMembershipRequest {
    return {
        path: `/api/groups/${encodeURIComponent(azureGroupId)}/owners/${encodeURIComponent(userId)}`,
        init: {
            method: 'DELETE',
        },
    };
}

export function buildAzureGroupMembershipRequest(
    azureGroupId: string,
    userId: string,
    action: AzureGroupMembershipAction
): AzureGroupMembershipRequest {
    const encodedGroupId = encodeURIComponent(azureGroupId);

    if (action === 'add') {
        return {
            path: `/api/groups/${encodedGroupId}/members`,
            init: {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({ userId }),
            },
        };
    }

    return {
        path: `/api/groups/${encodedGroupId}/members/${encodeURIComponent(userId)}`,
        init: {
            method: 'DELETE',
        },
    };
}

export function sanitizeAzureErrorReason(rawBody: string, status: number): string {
    let candidate = '';

    try {
        const parsed: unknown = JSON.parse(rawBody);
        if (parsed && typeof parsed === 'object') {
            const obj = parsed as { code?: unknown; error?: unknown; message?: unknown; details?: unknown };
            const parts = [obj.code, obj.error, obj.message, obj.details]
                .filter((part): part is string => typeof part === 'string' && part.trim().length > 0)
                .map((part) => part.trim());
            if (parts.length > 0) {
                candidate = parts.join(': ');
            }
        }
    } catch {
        candidate = rawBody;
    }

    const sanitized = redactString(candidate || `HTTP ${status}`, { redactUuids: true })
        .replace(/\s+/g, ' ')
        .trim();

    return sanitized.length > 200 ? `${sanitized.slice(0, 197)}...` : sanitized;
}

export async function requestAzureGroupMembershipChange(params: {
    azureGroupId: string;
    userId: string;
    action: AzureGroupMembershipAction;
    fetchService: (path: string, init: RequestInit) => Promise<AzureServiceFetchOutcome>;
    onHttpError?: (info: AzureHttpErrorInfo) => void;
}): Promise<AzureGroupMembershipResult> {
    if (params.action === 'remove') {
        const ownerReq = buildAzureGroupOwnerRemovalRequest(params.azureGroupId, params.userId);
        const ownerResult = await params.fetchService(ownerReq.path, ownerReq.init);
        if (ownerResult.ok && !ownerResult.response.ok) {
            const ownerErrText = await ownerResult.response.text().catch(() => 'Unknown Error');
            const ownerReason = sanitizeAzureErrorReason(ownerErrText, ownerResult.response.status);
            params.onHttpError?.({
                status: ownerResult.response.status,
                action: params.action,
                reason: `owner removal: ${ownerReason}`,
            });
            if (isLastAzureGroupOwnerError(ownerReason)) {
                return {
                    ok: false,
                    error: LAST_AZURE_GROUP_OWNER_ERROR_MESSAGE,
                    responseError: `HTTP ${ownerResult.response.status}: ${ownerReason}`,
                };
            }
        }
    }

    const { path, init } = buildAzureGroupMembershipRequest(
        params.azureGroupId,
        params.userId,
        params.action
    );

    const fetchResult = await params.fetchService(path, init);
    if (!fetchResult.ok) {
        return {
            ok: false,
            error: 'Fout bij communicatie met de Azure Management service.',
            responseError: fetchResult.userMessage,
        };
    }

    if (!fetchResult.response.ok) {
        const errorText = await fetchResult.response.text().catch(() => 'Unknown Error');
        const reason = sanitizeAzureErrorReason(errorText, fetchResult.response.status);
        params.onHttpError?.({
            status: fetchResult.response.status,
            action: params.action,
            reason,
        });
        return {
            ok: false,
            error: 'Fout bij communicatie met de Azure Management service.',
            responseError: `HTTP ${fetchResult.response.status}: ${reason}`,
        };
    }

    return { ok: true };
}
