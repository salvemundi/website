import { NextRequest, NextResponse } from 'next/server';
import { safeConsoleError } from '@/server/utils/logger';

export async function POST(request: NextRequest): Promise<NextResponse> {
    const financeServiceUrl = process.env.FINANCE_SERVICE_URL?.replace(/\/$/, '').trim();
    const internalToken = (process.env.INTERNAL_SERVICE_TOKEN || '').replace(/^"|"$/g, '').trim();
    if (!financeServiceUrl || !internalToken) {
        return NextResponse.json({ error: 'Service not configured' }, { status: 500 });
    }

    try {
        const formData = await request.formData();
        const id = formData.get('id');
        const idStr = typeof id === 'string' ? id : null;

        if (!idStr || !idStr.startsWith('tr_')) {
            return NextResponse.json({ error: 'Invalid payment ID' }, { status: 400 });
        }

        const response = await fetch(`${financeServiceUrl}/api/finance/webhook/mollie`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'x-webhook-secret': process.env.MOLLIE_WEBHOOK_SECRET || '',
                Authorization: `Bearer ${internalToken}`,
            },
            body: JSON.stringify({ id: idStr }),
        });

        if (!response.ok) {
            safeConsoleError(
                `[mollie-webhook][POST] Upstream finance-service returned HTTP ${response.status} for payment ${idStr}`
            );
            return NextResponse.json({ error: 'Upstream webhook processing failed' }, { status: 502 });
        }

        const text = await response.text();
        return new NextResponse(text, { status: response.status });
    } catch (error: unknown) {
        safeConsoleError('[mollie-webhook][POST] Failed to forward Mollie webhook:', error);
        return NextResponse.json({ error: 'Upstream webhook unavailable' }, { status: 502 });
    }
}
