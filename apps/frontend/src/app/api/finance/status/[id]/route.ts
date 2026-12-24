import { NextRequest, NextResponse } from 'next/server';
import {
    buildFinanceStatusUrl,
    isValidFinanceStatusId,
} from '@/server/integrations/FinanceApiClient';

export async function GET(
    _request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
    const { id } = await params;

    if (!isValidFinanceStatusId(id)) {
        return NextResponse.json({ error: 'Ongeldige betaalreferentie.' }, { status: 400 });
    }

    const financeServiceUrl = process.env.FINANCE_SERVICE_URL?.trim();
    const internalToken = (process.env.INTERNAL_SERVICE_TOKEN || '').replace(/^"|"$/g, '').trim();

    if (!financeServiceUrl || !internalToken) {
        return NextResponse.json({ error: 'Betaalservice niet geconfigureerd.' }, { status: 500 });
    }

    const targetUrl = buildFinanceStatusUrl(id, financeServiceUrl);
    if (!targetUrl) {
        return NextResponse.json({ error: 'Ongeldige betaalreferentie.' }, { status: 400 });
    }

    try {
        const response = await fetch(targetUrl.toString(), {
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${internalToken}`,
            },
            cache: 'no-store',
        });

        if (!response.ok) {
            return NextResponse.json({ error: 'Status check failed' }, { status: response.status });
        }

        const data = (await response.json()) as { payment_status?: string };
        return NextResponse.json({
            status: data.payment_status || 'open',
            payment_status: data.payment_status || 'open',
        });
    } catch {
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}
