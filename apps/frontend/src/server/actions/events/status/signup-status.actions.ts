'use server';

import { unstable_noStore as noStore } from 'next/cache';
import { getEnrichedSession } from '@/server/auth/auth-utils';
import { db, schema } from '@salvemundi/db';
import { eq, or, type SQL } from 'drizzle-orm';
import { fetchEventSignupByIdDb } from '@/server/internal/activiteiten/activiteiten-db.utils';
import { fetchPubCrawlSignupByIdDb } from '@/server/internal/kroegentocht/kroegentocht-signup-db.utils';
import { fetchTripSignupByIdDb } from '@/server/internal/reis/reis-signup-db.utils';
import { fetchFinancePaymentStatus, isValidFinanceStatusId } from '@/server/integrations/FinanceApiClient';
import {
    resolveSignupStatus,
    type FinanceStatusPayload,
    type TransactionLookupRow,
} from '@/server/internal/activiteiten/signup-status.utils';
import { type SignupStatusResult } from './types';
import { checkRateLimit } from '@/server/utils/ratelimit';
import { safeConsoleError } from '@/server/utils/logger';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function findTransactionByTokenDb(token: string): Promise<TransactionLookupRow | null> {
    const conditions: SQL[] = [
        eq(schema.transactions.mollie_id, token),
        eq(schema.transactions.transaction_id, token),
    ];
    if (UUID_REGEX.test(token)) {
        conditions.push(eq(schema.transactions.access_token, token));
    }

    const rows = await db
        .select({
            payment_status: schema.transactions.payment_status,
            product_type: schema.transactions.product_type,
            registration: schema.transactions.registration,
            pub_crawl_signup: schema.transactions.pub_crawl_signup,
            trip_signup: schema.transactions.trip_signup,
            mollie_id: schema.transactions.mollie_id,
            access_token: schema.transactions.access_token,
            transaction_id: schema.transactions.transaction_id,
        })
        .from(schema.transactions)
        .where(or(...conditions))
        .limit(1);

    return rows[0] ?? null;
}

export async function getSignupStatus(
    id?: string,
    transactionId?: string
): Promise<SignupStatusResult> {
    noStore();

    try {
        const rateLimitResult = await checkRateLimit('signup-status', 30, 60, 'Te veel verzoeken.');
        if (!rateLimitResult.success) {
            return { status: 'error' };
        }

        return await resolveSignupStatus(id, transactionId, {
            isValidToken: isValidFinanceStatusId,
            fetchFinanceStatus: async (token) => {
                const finRes = await fetchFinancePaymentStatus(token, { timeout: 5000 });
                if (!finRes?.ok) return null;
                return (await finRes.json()) as FinanceStatusPayload;
            },
            findTransactionByToken: findTransactionByTokenDb,
            fetchEventSignupById: fetchEventSignupByIdDb,
            fetchPubCrawlSignupById: fetchPubCrawlSignupByIdDb,
            fetchTripSignupById: fetchTripSignupByIdDb,
            getSessionUser: async () => (await getEnrichedSession())?.user ?? null,
        });
    } catch (error) {
        safeConsoleError('[signup-status.actions.ts][getSignupStatus] Failed to resolve status:', error);
        return { status: 'error' };
    }
}
