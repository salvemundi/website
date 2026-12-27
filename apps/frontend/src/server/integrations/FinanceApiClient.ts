import 'server-only';

import {
    fetchWithTimeout,
    getFinanceServiceUrl,
    getInternalHeaders,
} from '@/server/internal/activiteiten/activiteiten.utils';
import { safeConsoleError } from '@/server/utils/logger';

export type FinanceRegistrationType =
    | 'membership'
    | 'webshop_preorder'
    | 'event_signup'
    | 'pub_crawl_signup';

export interface FinancePaymentRequest {
    amount: number;
    description: string;
    productName?: string;
    registrationId?: number | string;
    registrationType: FinanceRegistrationType;
    email: string;
    firstName: string;
    lastName?: string;
    phoneNumber?: string | null;
    dateOfBirth?: string;
    isContribution?: boolean;
    isNewMember?: boolean;
    userId?: string | null;
    couponCode?: string | null;
    redirectUrl: string;
    webhookUrl?: string;
    idempotencyKey?: string;
}

export interface FinancePaymentResult {
    checkoutUrl?: string;
    mollieId?: string;
    accessToken?: string;
}

export interface FinanceTripPaymentRequest {
    signupId: number;
    tripId: number;
    paymentType: 'deposit' | 'final';
    isConfirmedByUser?: boolean;
}

export interface FinanceTripPaymentResult {
    checkoutUrl?: string;
    message?: string;
}

export interface FinanceApiClient {
    requestPayment(request: FinancePaymentRequest): Promise<FinancePaymentResult>;
    requestTripPayment(request: FinanceTripPaymentRequest): Promise<FinanceTripPaymentResult>;
}

interface FinanceCreateApiResponse {
    checkoutUrl?: string;
    mollie_id?: string;
    access_token?: string;
}

interface FinanceTripApiResponse {
    checkoutUrl?: string;
    message?: string;
}

interface FinanceErrorPayload {
    error?: string;
    message?: string;
}

export class FinanceConfigError extends Error {
    constructor(message = 'Betaalservice niet geconfigureerd.') {
        super(message);
        this.name = 'FinanceConfigError';
    }
}

export class FinanceApiError extends Error {
    readonly retryable: boolean;

    constructor(message: string, retryable: boolean) {
        super(message);
        this.name = 'FinanceApiError';
        this.retryable = retryable;
    }
}

const DEFAULT_FINANCE_TIMEOUT_MS = 10000;
const FINANCE_STATUS_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

export function isValidFinanceStatusId(id: string): boolean {
    return FINANCE_STATUS_ID_REGEX.test(id);
}

export function buildFinanceStatusUrl(
    id: string,
    baseUrl: string | undefined = getFinanceServiceUrl()
): URL | null {
    if (!baseUrl || !isValidFinanceStatusId(id)) {
        return null;
    }

    try {
        const base = new URL(baseUrl);
        const encodedId = encodeURIComponent(id);
        const expectedPath = `/api/finance/status/${encodedId}`;
        const target = new URL(expectedPath, base);

        if (target.origin !== base.origin || target.pathname !== expectedPath) {
            return null;
        }

        return target;
    } catch {
        return null;
    }
}

export async function fetchFinancePaymentStatus(
    id: string,
    options?: { timeout?: number }
): Promise<Response | null> {
    const url = buildFinanceStatusUrl(id);
    if (!url) {
        return null;
    }

    return fetchWithTimeout(url.toString(), {
        headers: getInternalHeaders(),
        cache: 'no-store',
        timeout: options?.timeout ?? 5000,
    });
}

export class HttpFinanceApiClient implements FinanceApiClient {
    async requestPayment(request: FinancePaymentRequest): Promise<FinancePaymentResult> {
        const financeServiceUrl = getFinanceServiceUrl();
        if (!financeServiceUrl) {
            throw new FinanceConfigError();
        }

        const headers: Record<string, string> = {
            ...getInternalHeaders(),
        };
        if (request.idempotencyKey) {
            headers['Idempotency-Key'] = request.idempotencyKey;
        }

        try {
            const response = await fetchWithTimeout(`${financeServiceUrl}/api/finance/create`, {
                method: 'POST',
                headers,
                timeout: DEFAULT_FINANCE_TIMEOUT_MS,
                body: JSON.stringify({
                    amount: request.amount,
                    description: request.description,
                    productName: request.productName,
                    registrationId: request.registrationId,
                    registrationType: request.registrationType,
                    email: request.email,
                    firstName: request.firstName,
                    lastName: request.lastName,
                    phoneNumber: request.phoneNumber,
                    dateOfBirth: request.dateOfBirth,
                    isContribution: request.isContribution,
                    isNewMember: request.isNewMember,
                    userId: request.userId ?? null,
                    couponCode: request.couponCode,
                    redirectUrl: request.redirectUrl,
                    webhookUrl: request.webhookUrl,
                    idempotencyKey: request.idempotencyKey,
                }),
            });

            if (!response.ok) {
                const errData = (await response.json().catch(() => ({}))) as FinanceErrorPayload;
                const retryable = response.status >= 500 || response.status === 429;
                safeConsoleError('[FinanceApiClient.ts][requestPayment] Finance service error:', errData);
                throw new FinanceApiError(
                    errData.message || errData.error || 'Betaalverzoek mislukt.',
                    retryable
                );
            }

            const data = (await response.json()) as FinanceCreateApiResponse;
            return {
                checkoutUrl: data.checkoutUrl,
                mollieId: data.mollie_id,
                accessToken: data.access_token,
            };
        } catch (error: unknown) {
            if (error instanceof FinanceApiError || error instanceof FinanceConfigError) {
                throw error;
            }

            safeConsoleError('[FinanceApiClient.ts][requestPayment]', error);
            throw new FinanceApiError('Interne fout bij starten betaling.', true);
        }
    }

    async requestTripPayment(request: FinanceTripPaymentRequest): Promise<FinanceTripPaymentResult> {
        const financeServiceUrl = getFinanceServiceUrl();
        if (!financeServiceUrl) {
            throw new FinanceConfigError();
        }

        try {
            const response = await fetchWithTimeout(`${financeServiceUrl}/api/finance/trip-payment-request`, {
                method: 'POST',
                headers: getInternalHeaders(),
                timeout: DEFAULT_FINANCE_TIMEOUT_MS,
                body: JSON.stringify({
                    signupId: request.signupId,
                    tripId: request.tripId,
                    paymentType: request.paymentType,
                    ...(request.isConfirmedByUser !== undefined
                        ? { isConfirmedByUser: request.isConfirmedByUser }
                        : {}),
                }),
            });

            if (!response.ok) {
                const errData = (await response.json().catch(() => ({}))) as FinanceErrorPayload;
                const retryable = response.status >= 500 || response.status === 429;
                safeConsoleError('[FinanceApiClient.ts][requestTripPayment] Finance service error:', errData);
                throw new FinanceApiError(
                    errData.message || errData.error || 'Betaalverzoek mislukt.',
                    retryable
                );
            }

            const data = (await response.json()) as FinanceTripApiResponse;
            return {
                checkoutUrl: data.checkoutUrl,
                message: data.message,
            };
        } catch (error: unknown) {
            if (error instanceof FinanceApiError || error instanceof FinanceConfigError) {
                throw error;
            }

            safeConsoleError('[FinanceApiClient.ts][requestTripPayment]', error);
            throw new FinanceApiError('Interne fout bij starten betaling.', true);
        }
    }
}

export const financeApiClient = new HttpFinanceApiClient();
