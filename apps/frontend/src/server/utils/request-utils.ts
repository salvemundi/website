import type { NextRequest } from 'next/server';
import { headers } from 'next/headers';
import { resolveTrustedOrigin } from '@/server/security/client-ip';

/**
 * Resolves the public-facing origin for a Next.js route handler request.
 * Prefers `PUBLIC_URL`, then validates proxy/Host headers against trusted origins.
 */
export function resolveRequestOrigin(request: NextRequest): string {
    return resolveTrustedOrigin(request.headers, request.nextUrl.origin);
}

export async function resolveActionOrigin(): Promise<string> {
    const headerList = await headers();
    return resolveTrustedOrigin(headerList);
}

export async function requireActionOrigin(): Promise<string> {
    const origin = await resolveActionOrigin();
    if (!origin) {
        throw new Error('Publieke applicatie-origin is niet geconfigureerd.');
    }
    return origin;
}
