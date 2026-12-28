export interface ResolvedRegistrationStatusUpdate {
    action: 'update' | 'skip';
    updateData?: Record<string, unknown>;
    skipReason?: string;
}

export function resolveRegistrationStatusUpdate(params: {
    registrationType: string;
    targetStatus: string;
    paymentType?: string;
    nowIso?: string;
}): ResolvedRegistrationStatusUpdate {
    const { registrationType, targetStatus, paymentType } = params;
    const now = params.nowIso ?? new Date().toISOString();

    if (registrationType === 'trip_signup') {
        if (targetStatus !== 'paid') {
            return {
                action: 'skip',
                skipReason: `Ignoring non-paid status '${targetStatus}' for trip_signup (no payment_status column; signup remains retryable)`,
            };
        }

        if (paymentType === 'full') {
            return {
                action: 'update',
                updateData: {
                    deposit_paid: true,
                    deposit_paid_at: now,
                    full_payment_paid: true,
                    full_payment_paid_at: now,
                    updated_at: now,
                },
            };
        }

        if (paymentType === 'final') {
            return {
                action: 'update',
                updateData: {
                    full_payment_paid: true,
                    full_payment_paid_at: now,
                    updated_at: now,
                },
            };
        }

        return {
            action: 'update',
            updateData: {
                deposit_paid: true,
                deposit_paid_at: now,
                updated_at: now,
            },
        };
    }

    if (registrationType === 'webshop_preorder') {
        if (targetStatus === 'paid') {
            return {
                action: 'update',
                updateData: {
                    deposit_paid: true,
                    deposit_paid_at: now,
                    status: 'completed',
                },
            };
        }

        if (['failed', 'canceled', 'expired'].includes(targetStatus)) {
            return {
                action: 'update',
                updateData: {
                    status: 'cancelled',
                },
            };
        }
    }

    return {
        action: 'update',
        updateData: { payment_status: targetStatus },
    };
}
