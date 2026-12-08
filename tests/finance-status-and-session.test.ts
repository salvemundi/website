import { describe, expect, it, mock } from 'bun:test';

const mockGetEnrichedSession = mock(async () => {
    throw new Error('ECONNREFUSED 10.0.0.5:5432 internal-db-secret');
});

const mockSafeConsoleError = mock(() => {});

mock.module('server-only', () => ({}));
mock.module('@/server/auth/auth-utils', () => ({
    getEnrichedSession: mockGetEnrichedSession,
}));
mock.module('@/server/utils/logger', () => ({
    safeConsoleError: mockSafeConsoleError,
}));

const { buildFinanceStatusUrl, isValidFinanceStatusId } = await import(
    '../apps/frontend/src/server/integrations/FinanceApiClient'
);
const { GET: getSessionRoute } = await import(
    '../apps/frontend/src/app/api/auth/get-session/route'
);

describe('buildFinanceStatusUrl & isValidFinanceStatusId', () => {
    const baseUrl = 'http://v7-acc-finance:3001';

    it('accepts Mollie IDs, UUIDs, and numeric IDs', () => {
        const validIds = [
            'tr_abc123',
            '550e8400-e29b-41d4-a716-446655440000',
            '12345',
        ];

        for (const id of validIds) {
            expect(isValidFinanceStatusId(id)).toBe(true);
            const url = buildFinanceStatusUrl(id, baseUrl);
            expect(url).not.toBeNull();
            expect(url?.origin).toBe('http://v7-acc-finance:3001');
            expect(url?.pathname).toBe(`/api/finance/status/${id}`);
        }
    });

    it('rejects path traversal, query injection, dots, slashes, and empty strings', () => {
        const invalidIds = [
            '',
            '.',
            '..',
            '../../admin',
            '../health',
            '?foo=bar',
            'tr_abc123?foo=bar',
            'tr_abc123#fragment',
            'tr_abc.123',
            'foo/bar',
            'a'.repeat(129),
        ];

        for (const id of invalidIds) {
            expect(isValidFinanceStatusId(id)).toBe(false);
            expect(buildFinanceStatusUrl(id, baseUrl)).toBeNull();
        }
    });

    it('returns null when baseUrl is missing or malformed', () => {
        expect(buildFinanceStatusUrl('tr_abc123', undefined)).toBeNull();
        expect(buildFinanceStatusUrl('tr_abc123', '')).toBeNull();
        expect(buildFinanceStatusUrl('tr_abc123', 'not-a-url')).toBeNull();
    });
});

describe('GET /api/auth/get-session', () => {
    it('returns a generic 500 JSON error without details or error message on failure', async () => {
        const response = await getSessionRoute(new Request('http://localhost:3000/api/auth/get-session'));
        expect(response.status).toBe(500);

        const body = (await response.json()) as Record<string, unknown>;
        expect(body).toEqual({ error: 'Internal Server Error' });
        expect(body.details).toBeUndefined();
        expect(body.message).toBeUndefined();
        expect(JSON.stringify(body)).not.toContain('ECONNREFUSED');
        expect(JSON.stringify(body)).not.toContain('internal-db-secret');
        expect(mockSafeConsoleError).toHaveBeenCalledTimes(1);
    });
});
