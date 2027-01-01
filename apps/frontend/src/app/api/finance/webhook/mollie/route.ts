import { NextRequest, NextResponse } from 'next/server';
import {
    CORRELATION_ID_HEADER,
    getCorrelationId,
    runWithCorrelationId,
    withCorrelationHeader,
} from '@salvemundi/logging';
import { safeConsoleError } from '@/shared/lib/logger';

export async function POST(request: NextRequest): Promise<NextResponse> {
    const incomingCorrelationId =
        request.headers instanceof Headers ? request.headers.get(CORRELATION_ID_HEADER) : null;

    return runWithCorrelationId(incomingCorrelationId, async () => {
        const correlationId = getCorrelationId() ?? '';
        const attachHeader = (res: NextResponse): NextResponse => {
            if (correlationId) {
                res.headers.set(CORRELATION_ID_HEADER, correlationId);
            }
            return res;
        };

        const financeServiceUrl = process.env.FINANCE_SERVICE_URL?.replace(/\/$/, '').trim();
        const internalToken = (process.env.INTERNAL_SERVICE_TOKEN || '').replace(/^"|"$/g, '').trim();
        if (!financeServiceUrl || !internalToken) {
            return attachHeader(NextResponse.json({ error: 'Service not configured' }, { status: 500 }));
        }

        try {
            const formData = await request.formData();
            const id = formData.get('id');
            const idStr = typeof id === 'string' ? id : null;

            if (!idStr || !idStr.startsWith('tr_')) {
                return attachHeader(NextResponse.json({ error: 'Invalid payment ID' }, { status: 400 }));
            }

            const response = await fetch(`${financeServiceUrl}/api/finance/webhook/mollie`, {
                method: 'POST',
                headers: withCorrelationHeader({
                    'Content-Type': 'application/json',
                    'x-webhook-secret': process.env.MOLLIE_WEBHOOK_SECRET || '',
                    Authorization: `Bearer ${internalToken}`,
                }),
                body: JSON.stringify({ id: idStr }),
            });

            if (!response.ok) {
                safeConsoleError(
                    `[mollie-webhook][POST] Upstream finance-service returned HTTP ${response.status} for payment ${idStr}`
                );
                return attachHeader(
                    NextResponse.json({ error: 'Upstream webhook processing failed' }, { status: 502 })
                );
            }

            const text = await response.text();
            return attachHeader(new NextResponse(text, { status: response.status }));
        } catch (error: unknown) {
            safeConsoleError('[mollie-webhook][POST] Failed to forward Mollie webhook:', error);
            return attachHeader(
                NextResponse.json({ error: 'Upstream webhook unavailable' }, { status: 502 })
            );
        }
    });
}
