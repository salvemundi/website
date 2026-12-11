import { timingSafeEqual } from 'node:crypto';

export function tokensMatchConstantTime(
    expected: string | null | undefined,
    provided: string | null | undefined
): boolean {
    if (!expected || !provided) return false;
    const expectedBuf = Buffer.from(expected, 'utf8');
    const providedBuf = Buffer.from(provided, 'utf8');
    if (expectedBuf.length !== providedBuf.length) return false;
    return timingSafeEqual(expectedBuf, providedBuf);
}
