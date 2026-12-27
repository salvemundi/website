import { and, eq, ne, or, sql, type SQL } from 'drizzle-orm';
import {
    event_signups,
    pub_crawl_signups,
    transactions,
    webshop_preorders,
} from './schema';

export const ACTIVE_CHECKOUT_PENDING_WINDOW_MINUTES = 15;

function requireSql(clause: SQL | undefined, label: string): SQL {
    if (!clause) {
        throw new Error(`Failed to construct SQL predicate: ${label}`);
    }
    return clause;
}

export function paidEventSignupWhere(): SQL {
    return eq(event_signups.payment_status, 'paid');
}

export function activeEventSignupWhere(
    pendingWindowMinutes: number = ACTIVE_CHECKOUT_PENDING_WINDOW_MINUTES
): SQL {
    return requireSql(
        or(
            eq(event_signups.payment_status, 'paid'),
            and(
                eq(event_signups.payment_status, 'open'),
                sql`${event_signups.created_at} >= NOW() - (${pendingWindowMinutes} * INTERVAL '1 minute')`
            )
        ),
        'activeEventSignupWhere'
    );
}

export function activeEventSignupCountWhere(
    eventId: number,
    excludeSignupId?: number,
    pendingWindowMinutes: number = ACTIVE_CHECKOUT_PENDING_WINDOW_MINUTES
): SQL {
    const conditions: SQL[] = [
        eq(event_signups.event_id, eventId),
        activeEventSignupWhere(pendingWindowMinutes),
    ];
    if (excludeSignupId !== undefined) {
        conditions.push(ne(event_signups.id, excludeSignupId));
    }
    return requireSql(and(...conditions), 'activeEventSignupCountWhere');
}

export function paidPubCrawlSignupWhere(): SQL {
    return eq(pub_crawl_signups.payment_status, 'paid');
}

export function completedWebshopPreorderWhere(): SQL {
    return eq(webshop_preorders.status, 'completed');
}

export function activeWebshopPreorderWhere(): SQL {
    return requireSql(
        or(
            eq(webshop_preorders.status, 'completed'),
            and(
                eq(webshop_preorders.status, 'awaiting_deposit'),
                sql`${webshop_preorders.created_at} >= NOW() - (${ACTIVE_CHECKOUT_PENDING_WINDOW_MINUTES} * INTERVAL '1 minute')`
            )
        ),
        'activeWebshopPreorderWhere'
    );
}

export function paidTransactionWhere(): SQL {
    return eq(transactions.payment_status, 'paid');
}
