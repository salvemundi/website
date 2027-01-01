import { withCorrelationHeader } from '@salvemundi/logging';

export const getFinanceServiceUrl = () =>
    process.env.FINANCE_SERVICE_URL;

export const getInternalHeaders = () => {
    const token = (process.env.INTERNAL_SERVICE_TOKEN || '').replace(/^"|"$/g, '').trim();
    return withCorrelationHeader({
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`,
    });
};

export async function fetchWithTimeout(url: string, options: RequestInit & { timeout?: number } = {}) {
    const { timeout = 10000, ...fetchOptions } = options;
    const controller = new AbortController();
    const id = setTimeout(() => controller.abort(), timeout);

    try {
        const response = await fetch(url, {
            ...fetchOptions,
            signal: controller.signal
        });
        clearTimeout(id);
        return response;
    } catch (error) {
        clearTimeout(id);
        throw error;
    }
}

