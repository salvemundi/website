import { NextRequest, NextResponse } from 'next/server';
import { CORRELATION_ID_HEADER, runWithCorrelationId } from '@salvemundi/logging';
import { timingSafeCompare } from '@salvemundi/validations/security';
import { runNdaExpiryCheckInternal } from '@/server/actions/beheer/nda/nda-expiry.utils';
import { getNdaSettingsInternal } from '@/server/queries/nda/beheer-nda.queries';
import { safeConsoleError } from '@/shared/lib/logger';

export async function GET(request: NextRequest) {
    const incomingCorrelationId =
        request.headers instanceof Headers ? request.headers.get(CORRELATION_ID_HEADER) : null;
    return runWithCorrelationId(incomingCorrelationId, async () => {
        const secret = (process.env.CRON_SECRET || '').trim();
        const authHeader = request.headers.get('authorization') || '';

        if (!secret || !timingSafeCompare(authHeader, `Bearer ${secret}`)) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        }

        const settings = await getNdaSettingsInternal();
        if (!settings.isActive) {
            return NextResponse.json({ success: true, skipped: true, reason: 'NDA system is not active' });
        }

        try {
            const result = await runNdaExpiryCheckInternal();
            return NextResponse.json({ success: true, ...result });
        } catch (error) {
            safeConsoleError('[nda-expiry-check/route.ts][GET] Failed to run NDA expiry check:', error);
            return NextResponse.json({ error: 'NDA expiry check failed' }, { status: 500 });
        }
    });
}
