export function isSafeRedirectUrl(rawUrl: string): boolean {
    const trimmed = rawUrl.trim();
    if (!trimmed) return false;

    if (trimmed.startsWith('/')) {
        return !trimmed.startsWith('//') && !trimmed.startsWith('/\\');
    }

    try {
        const parsed = new URL(trimmed);
        return parsed.protocol === 'https:' || parsed.protocol === 'http:';
    } catch {
        return false;
    }
}
