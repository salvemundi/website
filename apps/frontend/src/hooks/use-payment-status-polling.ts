'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
    DEFAULT_PAYMENT_POLL_INTERVAL_MS,
    DEFAULT_PAYMENT_POLL_MAX_ATTEMPTS,
    isFinalPaymentStatus,
    resolvePollOutcome,
    shouldContinuePolling,
    type PaymentPollingStatus,
    type PaymentStatus,
} from '@/hooks/payment-status-polling.utils';

export interface UsePaymentStatusPollingOptions {
    initialStatus: PaymentStatus;
    poll?: () => Promise<PaymentStatus>;
    intervalMs?: number;
    maxAttempts?: number;
    onPaid?: () => void;
    onStatusChange?: (status: PaymentPollingStatus) => void;
}

export interface UsePaymentStatusPollingResult {
    status: PaymentPollingStatus;
    isPolling: boolean;
    attempts: number;
    recheck: () => void;
}

export function usePaymentStatusPolling({
    initialStatus,
    poll,
    intervalMs = DEFAULT_PAYMENT_POLL_INTERVAL_MS,
    maxAttempts = DEFAULT_PAYMENT_POLL_MAX_ATTEMPTS,
    onPaid,
    onStatusChange,
}: UsePaymentStatusPollingOptions): UsePaymentStatusPollingResult {
    const [status, setStatus] = useState<PaymentPollingStatus>(initialStatus);
    const [attempts, setAttempts] = useState(0);
    const [isPolling, setIsPolling] = useState(
        Boolean(poll) && !isFinalPaymentStatus(initialStatus) && initialStatus === 'open'
    );
    const [cycle, setCycle] = useState(0);

    const pollRef = useRef(poll);
    const onPaidRef = useRef(onPaid);
    const onStatusChangeRef = useRef(onStatusChange);
    const paidNotifiedRef = useRef(initialStatus === 'paid');

    useEffect(() => {
        pollRef.current = poll;
    }, [poll]);

    useEffect(() => {
        onPaidRef.current = onPaid;
    }, [onPaid]);

    useEffect(() => {
        onStatusChangeRef.current = onStatusChange;
    }, [onStatusChange]);

    useEffect(() => {
        onStatusChangeRef.current?.(status);
        if (status === 'paid' && !paidNotifiedRef.current) {
            paidNotifiedRef.current = true;
            onPaidRef.current?.();
        }
    }, [status]);

    useEffect(() => {
        if (!isPolling || !pollRef.current) {
            return undefined;
        }

        const controller = new AbortController();
        const isAborted = (): boolean => controller.signal.aborted;
        let timeoutId: ReturnType<typeof setTimeout> | null = null;
        let currentAttempts = 0;

        const clearPendingTimer = () => {
            if (timeoutId !== null) {
                clearTimeout(timeoutId);
                timeoutId = null;
            }
        };

        const runCheck = async () => {
            if (isAborted() || !pollRef.current) return;
            if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
                return;
            }

            currentAttempts += 1;
            setAttempts(currentAttempts);

            try {
                const nextStatus = await pollRef.current();
                if (isAborted()) return;

                const resolved = resolvePollOutcome(
                    nextStatus,
                    currentAttempts,
                    maxAttempts
                );
                setStatus(resolved);

                if (shouldContinuePolling(resolved, currentAttempts, maxAttempts)) {
                    timeoutId = setTimeout(() => {
                        void runCheck();
                    }, intervalMs);
                } else {
                    setIsPolling(false);
                }
            } catch {
                if (isAborted()) return;
                if (currentAttempts >= maxAttempts) {
                    setStatus('timeout');
                    setIsPolling(false);
                } else {
                    timeoutId = setTimeout(() => {
                        void runCheck();
                    }, intervalMs);
                }
            }
        };

        const handleVisibilityChange = () => {
            if (isAborted()) return;
            if (document.visibilityState === 'hidden') {
                clearPendingTimer();
            } else if (shouldContinuePolling('open', currentAttempts, maxAttempts)) {
                clearPendingTimer();
                void runCheck();
            }
        };

        if (typeof document !== 'undefined') {
            document.addEventListener('visibilitychange', handleVisibilityChange);
        }

        timeoutId = setTimeout(() => {
            void runCheck();
        }, intervalMs);

        return () => {
            controller.abort();
            clearPendingTimer();
            if (typeof document !== 'undefined') {
                document.removeEventListener('visibilitychange', handleVisibilityChange);
            }
        };
    }, [isPolling, cycle, intervalMs, maxAttempts]);

    const recheck = useCallback(() => {
        if (!pollRef.current) return;
        setAttempts(0);
        setStatus('open');
        setIsPolling(true);
        setCycle((prev) => prev + 1);
    }, []);

    return {
        status,
        isPolling,
        attempts,
        recheck,
    };
}
