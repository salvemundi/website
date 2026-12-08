'use client';

import NextLink from 'next/link';
import type { ComponentProps } from 'react';

const NON_PREFETCHED_PREFIXES = ['/beheer', '/profiel', '/pizza', '/camera'] as const;

function shouldDisableDefaultPrefetch(href: ComponentProps<typeof NextLink>['href']): boolean {
    const pathname = typeof href === 'string' ? href : href.pathname;
    if (!pathname) return false;
    return NON_PREFETCHED_PREFIXES.some(
        (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
    );
}

export default function Link({ prefetch, href, ...props }: ComponentProps<typeof NextLink>) {
    const resolvedPrefetch = prefetch !== undefined
        ? prefetch
        : shouldDisableDefaultPrefetch(href)
            ? false
            : undefined;

    return <NextLink href={href} prefetch={resolvedPrefetch} {...props} />;
}
