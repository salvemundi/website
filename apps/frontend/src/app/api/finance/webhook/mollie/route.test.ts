import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { NextRequest } from 'next/server';
import { POST } from './route';
import { calculateTripPricing } from '@/lib/reis/pricing';
import type { Trip } from '@salvemundi/validations';

function createFormRequest(id?: string, headers?: HeadersInit): NextRequest {
    const formData = new FormData();
    if (id !== undefined) {
        formData.set('id', id);
    }
    return {
        headers: new Headers(headers),
        formData: async () => formData,
    } as unknown as NextRequest;
}

void describe('Mollie webhook proxy (/api/finance/webhook/mollie)', () => {
    const origFetch = globalThis.fetch;
    let prevFinanceUrl: string | undefined;
    let prevToken: string | undefined;

    beforeEach(() => {
        prevFinanceUrl = process.env.FINANCE_SERVICE_URL;
        prevToken = process.env.INTERNAL_SERVICE_TOKEN;
        process.env.FINANCE_SERVICE_URL = 'http://finance-service.internal';
        process.env.INTERNAL_SERVICE_TOKEN = 'test-internal-token';
    });

    afterEach(() => {
        globalThis.fetch = origFetch;
        if (prevFinanceUrl === undefined) {
            delete process.env.FINANCE_SERVICE_URL;
        } else {
            process.env.FINANCE_SERVICE_URL = prevFinanceUrl;
        }
        if (prevToken === undefined) {
            delete process.env.INTERNAL_SERVICE_TOKEN;
        } else {
            process.env.INTERNAL_SERVICE_TOKEN = prevToken;
        }
    });

    void it('returns 502 when finance-service returns HTTP 500 so Mollie retries', async () => {
        globalThis.fetch = (async () => new Response('upstream failure', { status: 500 })) as unknown as typeof fetch;

        const res = await POST(createFormRequest('tr_test123'));
        assert.equal(res.status, 502);
    });

    void it('returns 502 when fetch throws a network error (never 200)', async () => {
        globalThis.fetch = (async () => {
            throw new Error('ECONNREFUSED');
        }) as unknown as typeof fetch;

        const res = await POST(createFormRequest('tr_test123'));
        assert.equal(res.status, 502);
    });

    void it('returns 200 when finance-service succeeds, forwards x-correlation-id, and handles 400/500', async () => {
        let forwardedCorrelationId: string | undefined;
        globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
            const headersObj = init?.headers as Record<string, string> | undefined;
            forwardedCorrelationId = headersObj?.['x-correlation-id'];
            return new Response('OK', { status: 200 });
        }) as unknown as typeof fetch;

        const okRes = await POST(
            createFormRequest('tr_valid123', { 'x-correlation-id': 'webhook-corr-99' })
        );
        assert.equal(okRes.status, 200);
        assert.equal(forwardedCorrelationId, 'webhook-corr-99');
        assert.equal(okRes.headers.get('x-correlation-id'), 'webhook-corr-99');

        const badId = await POST(createFormRequest('invalid_id'));
        assert.equal(badId.status, 400);

        delete process.env.FINANCE_SERVICE_URL;
        const missingEnv = await POST(createFormRequest('tr_valid123'));
        assert.equal(missingEnv.status, 500);
    });
});

void describe('calculateTripPricing rounding & non-negative clamping', () => {
    void it('clamps negative totals and rounds cents cleanly without -0', () => {
        const trip = {
            id: 1,
            base_price: 50,
            crew_discount: 120,
            deposit_amount: 30,
        } as unknown as Trip;

        const result = calculateTripPricing(trip, 'crew', [], [], 'final');
        assert.equal(result.total, 0);
        assert.equal(result.remaining, 0);
        assert.equal(result.toPayNow, 0);
        assert.equal(Object.is(result.total, 0), true);
    });
});
