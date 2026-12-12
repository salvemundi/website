import crypto from 'node:crypto';

function getCalendarSecret(): string {
    const secret = process.env.BETTER_AUTH_SECRET || process.env.DIRECTUS_SECRET || process.env.INTERNAL_SERVICE_TOKEN;
    if (!secret || secret.length < 16) {
        throw new Error('[calendar-token.ts][getCalendarSecret] Server authentication secret is missing or insufficient in environment variables.');
    }
    return secret;
}

/** Scope van de persoonlijke fotografen-agenda (`/api/camera/ics`). */
export const PHOTOGRAPHER_CALENDAR_SCOPE = 'fotograaf';

/**
 * Zonder `scope` is dit het token van de activiteiten-feed (bestaande links blijven werken).
 * Met een scope (bijv. 'fotograaf') is het token alleen geldig voor die feed.
 */
function signingInput(email: string, scope?: string): string {
    return scope ? `${scope}:${email}` : email;
}

export function generateCalendarToken(email: string, scope?: string): string {
    if (!email || typeof email !== 'string') return '';
    try {
        const normalizedEmail = email.trim().toLowerCase();
        const secret = getCalendarSecret();
        const signature = crypto
            .createHmac('sha256', secret)
            .update(signingInput(normalizedEmail, scope))
            .digest('base64url');
        const payload = Buffer.from(normalizedEmail, 'utf8').toString('base64url');
        return `${payload}.${signature}`;
    } catch {
        return '';
    }
}

export function verifyCalendarToken(token: string, scope?: string): { email: string } | null {
    if (!token || typeof token !== 'string' || !token.includes('.')) return null;
    const [payload, signature] = token.split('.');
    if (!payload || !signature || signature.length !== 43) return null;

    try {
        const email = Buffer.from(payload, 'base64url').toString('utf8');
        if (!email || email.length > 254 || !email.includes('@')) return null;

        const secret = getCalendarSecret();
        const expectedSignature = crypto
            .createHmac('sha256', secret)
            .update(signingInput(email.trim().toLowerCase(), scope))
            .digest('base64url');

        const sigBuf = Buffer.from(signature);
        const expBuf = Buffer.from(expectedSignature);

        if (sigBuf.length === expBuf.length && crypto.timingSafeEqual(sigBuf, expBuf)) {
            return { email: email.trim().toLowerCase() };
        }
        return null;
    } catch {
        return null;
    }
}
