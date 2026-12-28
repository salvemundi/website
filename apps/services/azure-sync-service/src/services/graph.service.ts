import { safeConsoleError, logInfo } from '../utils/logger.js';
import { Client } from '@microsoft/microsoft-graph-client';
import { getGraphClient } from '../config/azure.js';

export interface AzureUser {
    id: string;
    displayName: string;
    givenName: string;
    surname: string;
    mail: string;
    userPrincipalName: string;
    mobilePhone: string;
    businessPhones: string[];
    jobTitle?: string | null;
    birthday?: string;
    otherMails?: string[];
    customSecurityAttributes?: {
        SalveMundiLidmaatschap?: {
            VerloopdatumStr?: string;
            Verloopdatum?: string;
            Geboortedatum?: string;
            OrigineleBetaalDatumStr?: string;
            OrigineleBetaalDatum?: string;
        };
    };
}

export interface AzureGroup {
    id: string;
    displayName: string;
}

interface GraphErrorShape {
    statusCode?: number;
    code?: string;
    message?: string;
    headers?: Headers | Record<string, string>;
}

const RETRYABLE_STATUS_CODES = new Set([429, 500, 502, 503, 504]);

function getRetryDelayMs(error: GraphErrorShape, attempt: number): number {
    const rawHeader = error.headers instanceof Headers
        ? error.headers.get('retry-after')
        : error.headers?.['retry-after'] || error.headers?.['Retry-After'];
    if (rawHeader) {
        const seconds = Number(rawHeader);
        if (!Number.isNaN(seconds) && seconds > 0) {
            return Math.min(seconds * 1000, 30000);
        }
    }
    return Math.pow(2, attempt) * 1000;
}

export class GraphService {
    private static getClient(): Client {
        return getGraphClient();
    }

    private static async executeWithRetry<T>(
        operation: () => Promise<T>,
        context: string,
        retries = 3
    ): Promise<T> {
        for (let attempt = 0; attempt < retries; attempt++) {
            try {
                return await operation();
            } catch (error: unknown) {
                const err = error as GraphErrorShape;
                const statusCode = err.statusCode;
                const isRetryable = statusCode === undefined || statusCode === -1 || RETRYABLE_STATUS_CODES.has(statusCode);
                if (!isRetryable || attempt === retries - 1) {
                    throw error;
                }
                const delay = getRetryDelayMs(err, attempt);
                safeConsoleError(`[graph.service.ts][${context}] Request failed (Status ${statusCode ?? 'network'}), retrying in ${delay}ms...`);
                await new Promise(resolve => setTimeout(resolve, delay));
            }
        }
        throw new Error(`Graph request failed after ${retries} retries (${context})`);
    }

    static async getUser(userId: string): Promise<AzureUser | null> {
        try {
            return await this.executeWithRetry(
                () => this.getClient()
                    .api(`/users/${encodeURIComponent(userId)}`)
                    .select('id,displayName,givenName,surname,mail,userPrincipalName,mobilePhone,jobTitle,customSecurityAttributes,birthday,otherMails')
                    .get() as Promise<AzureUser>,
                'getUser'
            );
        } catch (error: unknown) {
            const err = error as GraphErrorShape;
            if (err.statusCode === 404 || err.code === 'Request_ResourceNotFound') {
                return null;
            }
            throw error;
        }
    }

    static async getUserByEmail(email: string): Promise<AzureUser | null> {
        const escaped = email.replace(/'/g, "''");
        const response = await this.executeWithRetry(
            () => this.getClient()
                .api('/users')
                .filter(`mail eq '${escaped}' or userPrincipalName eq '${escaped}'`)
                .select('id,displayName,givenName,surname,mail,userPrincipalName,mobilePhone,jobTitle,customSecurityAttributes,birthday')
                .get() as Promise<{ value?: AzureUser[] }>,
            'getUserByEmail'
        );
        return response.value?.[0] || null;
    }

    static async getAllUsers(): Promise<AzureUser[]> {
        logInfo('[graph.service.ts][getAllUsers] getAllUsers started');
        const client = this.getClient();
        const selectFields = 'id,displayName,givenName,surname,mail,userPrincipalName,mobilePhone,jobTitle,customSecurityAttributes,otherMails';

        try {
            let response = await this.executeWithRetry(
                () => client.api('/users').select(selectFields).top(100).get() as Promise<Record<string, unknown>>,
                'getAllUsers'
            );

            const allUsers: AzureUser[] = [...((response.value as AzureUser[] | undefined) || [])];
            let page = 1;

            while (response['@odata.nextLink']) {
                page++;
                const nextLink = response['@odata.nextLink'] as string;
                logInfo(`[graph.service.ts][getAllUsers] Fetching users (page ${page})...`);
                response = await this.executeWithRetry(
                    () => client.api(nextLink).get() as Promise<Record<string, unknown>>,
                    'getAllUsers'
                );
                allUsers.push(...((response.value as AzureUser[] | undefined) || []));
            }

            return allUsers;
        } catch (error: unknown) {
            safeConsoleError('[graph.service.ts][getAllUsers] Error in getAllUsers:', JSON.stringify(error, null, 2));
            throw error;
        }
    }

    static async getUserGroups(userId: string): Promise<AzureGroup[]> {
        const client = this.getClient();
        let response = await this.executeWithRetry(
            () => client
                .api(`/users/${encodeURIComponent(userId)}/memberOf/microsoft.graph.group`)
                .select('id,displayName')
                .top(999)
                .get() as Promise<Record<string, unknown>>,
            'getUserGroups'
        );

        const groups: AzureGroup[] = [...((response.value as AzureGroup[] | undefined) || [])];

        while (response['@odata.nextLink']) {
            const nextLink = response['@odata.nextLink'] as string;
            response = await this.executeWithRetry(
                () => client.api(nextLink).get() as Promise<Record<string, unknown>>,
                'getUserGroups'
            );
            groups.push(...((response.value as AzureGroup[] | undefined) || []));
        }

        return groups;
    }

    static async getUserOwnedGroups(userId: string): Promise<AzureGroup[]> {
        const client = this.getClient();
        try {
            let response = await this.executeWithRetry(
                () => client
                    .api(`/users/${encodeURIComponent(userId)}/ownedObjects/microsoft.graph.group`)
                    .select('id,displayName')
                    .top(999)
                    .get() as Promise<Record<string, unknown>>,
                'getUserOwnedGroups'
            );

            const groups: AzureGroup[] = [...((response.value as AzureGroup[] | undefined) || [])];

            while (response['@odata.nextLink']) {
                const nextLink = response['@odata.nextLink'] as string;
                response = await this.executeWithRetry(
                    () => client.api(nextLink).get() as Promise<Record<string, unknown>>,
                    'getUserOwnedGroups'
                );
                groups.push(...((response.value as AzureGroup[] | undefined) || []));
            }

            return groups;
        } catch (error: unknown) {
            const err = error as GraphErrorShape;
            if (err.statusCode === 403 || err.message?.includes('Insufficient privileges')) {
                safeConsoleError(`[graph.service.ts][getUserOwnedGroups] Insufficient privileges to read owned groups for user ${userId}. Returning empty list.`);
                return [];
            }
            throw error;
        }
    }

    static async getGroupOwners(groupId: string): Promise<string[]> {
        const client = this.getClient();
        try {
            let response = await this.executeWithRetry(
                () => client
                    .api(`/groups/${encodeURIComponent(groupId)}/owners`)
                    .select('id')
                    .top(999)
                    .get() as Promise<Record<string, unknown>>,
                'getGroupOwners'
            );

            const owners: string[] = ((response.value as { id: string }[] | undefined) || []).map(o => o.id);

            while (response['@odata.nextLink']) {
                const nextLink = response['@odata.nextLink'] as string;
                response = await this.executeWithRetry(
                    () => client.api(nextLink).get() as Promise<Record<string, unknown>>,
                    'getGroupOwners'
                );
                owners.push(...((response.value as { id: string }[] | undefined) || []).map(o => o.id));
            }

            return owners;
        } catch (error: unknown) {
            const err = error as GraphErrorShape;
            if (err.statusCode === 403 || err.message?.includes('Insufficient privileges')) {
                safeConsoleError(`[graph.service.ts][getGroupOwners] Insufficient privileges to read owners of group ${groupId}. Returning empty list.`);
                return [];
            }
            throw error;
        }
    }

    static async getBatchGroupDetails(groupIds: string[]): Promise<Map<string, { members: string[]; owners: string[] }>> {
        const result = new Map<string, { members: string[]; owners: string[] }>();
        const client = this.getClient();

        for (const id of groupIds) {
            try {
                let response = await this.executeWithRetry(
                    () => client.api(`/groups/${encodeURIComponent(id)}/members`).select('id').top(999).get() as Promise<Record<string, unknown>>,
                    'getBatchGroupDetails'
                );
                const members: string[] = ((response.value as { id: string }[] | undefined) || []).map(m => m.id);

                while (response['@odata.nextLink']) {
                    const nextLink = response['@odata.nextLink'] as string;
                    response = await this.executeWithRetry(
                        () => client.api(nextLink).get() as Promise<Record<string, unknown>>,
                        'getBatchGroupDetails'
                    );
                    members.push(...((response.value as { id: string }[] | undefined) || []).map(m => m.id));
                }

                const owners = await this.getGroupOwners(id);
                result.set(id, { members, owners });
            } catch (error: unknown) {
                const message = error instanceof Error ? error.message : String(error);
                safeConsoleError(`[graph.service.ts][getBatchGroupDetails] Failed to fetch details for group ${id}:`, message);
                result.set(id, { members: [], owners: [] });
            }
        }

        return result;
    }

    static async getUserPhotosBatch(userIds: string[]): Promise<Map<string, { buffer: Buffer; contentType: string } | null>> {
        const result = new Map<string, { buffer: Buffer; contentType: string } | null>();
        const client = this.getClient();

        for (let i = 0; i < userIds.length; i += 20) {
            let pendingIds = userIds.slice(i, i + 20);

            for (let attempt = 0; attempt < 3 && pendingIds.length > 0; attempt++) {
                const requests = pendingIds.map(id => ({
                    id,
                    method: 'GET',
                    url: `/users/${encodeURIComponent(id)}/photo/$value`
                }));

                try {
                    const batchResponse = await this.executeWithRetry(
                        () => client.api('/$batch').post({ requests }) as Promise<{
                            responses: { id: string; status: number; body: string; headers?: Record<string, string> }[];
                        }>,
                        'getUserPhotosBatch'
                    );

                    const retryIds: string[] = [];
                    let maxRetryDelayMs = 0;

                    for (const res of batchResponse.responses) {
                        if (res.status === 200) {
                            const buffer = Buffer.from(res.body, 'base64');
                            const contentType = res.headers?.['Content-Type'] || res.headers?.['content-type'] || 'image/jpeg';
                            result.set(res.id, { buffer, contentType });
                        } else if (RETRYABLE_STATUS_CODES.has(res.status) && attempt < 2) {
                            retryIds.push(res.id);
                            const delay = getRetryDelayMs({ statusCode: res.status, headers: res.headers }, attempt);
                            if (delay > maxRetryDelayMs) {
                                maxRetryDelayMs = delay;
                            }
                        } else {
                            result.set(res.id, null);
                        }
                    }

                    pendingIds = retryIds;
                    if (pendingIds.length > 0 && maxRetryDelayMs > 0) {
                        await new Promise(resolve => setTimeout(resolve, maxRetryDelayMs));
                    }
                } catch (error) {
                    safeConsoleError('[graph.service.ts][getUserPhotosBatch] Batch photo fetch failed:', error);
                    pendingIds.forEach(id => {
                        if (!result.has(id)) result.set(id, null);
                    });
                    pendingIds = [];
                }
            }
        }

        return result;
    }

    static async getUserPhoto(userId: string): Promise<{ buffer: Buffer; contentType: string } | null> {
        try {
            const response = await this.executeWithRetry(
                () => this.getClient().api(`/users/${encodeURIComponent(userId)}/photo/$value`).get(),
                'getUserPhoto'
            );
            if (!response) return null;

            let buffer: Buffer;
            if (response instanceof Blob) {
                const arrayBuffer = await response.arrayBuffer();
                buffer = Buffer.from(arrayBuffer);
            } else {
                buffer = Buffer.from(response);
            }

            return { buffer, contentType: 'image/jpeg' };
        } catch (error: unknown) {
            const err = error as GraphErrorShape;
            if (err.statusCode === 404 || err.code === 'ImageNotFound' || err.code === 'ResourceNotFound') {
                return null;
            }
            safeConsoleError(`[graph.service.ts][getUserPhoto] Error fetching photo for user ${userId}:`, error);
            return null;
        }
    }
}
