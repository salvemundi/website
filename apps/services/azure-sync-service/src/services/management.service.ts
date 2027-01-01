import { withCorrelationHeader } from '@salvemundi/logging';
import { logInfo, safeConsoleError } from '../utils/logger.js';

const RETRYABLE_HTTP_STATUSES = new Set([429, 502, 503, 504]);

export class ManagementService {
    private static getConfig() {
        const baseUrl = process.env.AZURE_MANAGEMENT_SERVICE_URL?.replace(/\/$/, '').trim();
        if (!baseUrl) {
            throw new Error('AZURE_MANAGEMENT_SERVICE_URL is not configured');
        }
        const token = process.env.INTERNAL_SERVICE_TOKEN?.replace(/^"|"$/g, '').trim();
        return { baseUrl, token };
    }

    private static async fetchWithRetry(
        url: string,
        init: RequestInit,
        context: string,
        retries = 3
    ): Promise<Response> {
        for (let attempt = 0; attempt < retries; attempt++) {
            try {
                const response = await fetch(url, init);
                if (!RETRYABLE_HTTP_STATUSES.has(response.status) || attempt === retries - 1) {
                    return response;
                }
                const retryAfter = Number(response.headers.get('retry-after'));
                const delay = !Number.isNaN(retryAfter) && retryAfter > 0
                    ? Math.min(retryAfter * 1000, 30000)
                    : Math.pow(2, attempt) * 1000;
                safeConsoleError(`[management.service.ts][${context}] Transient status ${response.status}, retrying in ${delay}ms...`);
                await new Promise(resolve => setTimeout(resolve, delay));
            } catch (error) {
                if (attempt === retries - 1) throw error;
                const delay = Math.pow(2, attempt) * 1000;
                safeConsoleError(`[management.service.ts][${context}] Network error, retrying in ${delay}ms...`);
                await new Promise(resolve => setTimeout(resolve, delay));
            }
        }
        throw new Error(`Management Service request failed after ${retries} retries`);
    }

    static async addGroupMember(groupId: string, userId: string): Promise<void> {
        const { baseUrl, token } = this.getConfig();
        logInfo(`[management.service.ts][addGroupMember] Delegating addGroupMember(group: ${groupId}, user: ${userId}) to ${baseUrl}`);

        const response = await this.fetchWithRetry(
            `${baseUrl}/api/groups/${encodeURIComponent(groupId)}/members`,
            {
                method: 'POST',
                headers: withCorrelationHeader({
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${token}`
                }),
                body: JSON.stringify({ userId })
            },
            'addGroupMember'
        );

        if (!response.ok) {
            const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
            const errorMessage = typeof body.error === 'string' ? body.error : response.statusText;
            throw new Error(`Management Service error: ${errorMessage}`);
        }
    }

    static async removeGroupMember(groupId: string, userId: string): Promise<void> {
        const { baseUrl, token } = this.getConfig();
        logInfo(`[management.service.ts][removeGroupMember] Delegating removeGroupMember(group: ${groupId}, user: ${userId}) to ${baseUrl}`);

        const response = await this.fetchWithRetry(
            `${baseUrl}/api/groups/${encodeURIComponent(groupId)}/members/${encodeURIComponent(userId)}`,
            {
                method: 'DELETE',
                headers: withCorrelationHeader({
                    'Authorization': `Bearer ${token}`
                })
            },
            'removeGroupMember'
        );

        if (!response.ok) {
            const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
            const errorMessage = typeof body.error === 'string' ? body.error : response.statusText;
            throw new Error(`Management Service error: ${errorMessage}`);
        }
    }

    static async updateUserPrincipalName(userId: string, newUpn: string): Promise<void> {
        const { baseUrl, token } = this.getConfig();
        logInfo(`[management.service.ts][updateUserPrincipalName] Delegating UPN update for ${userId} to ${newUpn} at ${baseUrl}`);

        const response = await this.fetchWithRetry(
            `${baseUrl}/api/users/${encodeURIComponent(userId)}`,
            {
                method: 'PATCH',
                headers: withCorrelationHeader({
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${token}`
                }),
                body: JSON.stringify({ userPrincipalName: newUpn, mail: newUpn })
            },
            'updateUserPrincipalName'
        );

        if (!response.ok) {
            const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
            const errorMessage = typeof body.error === 'string' ? body.error : response.statusText;
            throw new Error(`Management Service error: ${errorMessage}`);
        }
    }
}
