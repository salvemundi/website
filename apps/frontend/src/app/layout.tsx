import { cache, type ReactNode } from 'react';
import type { Metadata, Viewport } from 'next';
import dynamic from 'next/dynamic';
import { unstable_cache } from 'next/cache';
import { headers } from 'next/headers';
import localFont from 'next/font/local';

import { Box, ColorSchemeScript, mantineHtmlProps } from '@mantine/core';
import { MantineAppProvider } from '@/components/providers/MantineAppProvider';
import { BRAND_COLORS } from '@/lib/config/theme';
import './globals.css';

import { getDocumenten } from '@/server/actions/public/website.actions';
import { getCommittees } from '@/server/actions/public/committees.actions';
import { getCachedDisabledRoutes } from '@/lib/config/feature-flags';
import { getEnrichedSession } from '@/server/auth/auth-utils';
import { checkBeheerAccess } from '@/server/actions/beheer/beheer-utils.actions';
import { safeConsoleError } from '@/server/utils/logger';
import type { ExtendedSession, ImpersonationInfo } from '@/types/auth';

import NavigationHeader from '@/components/islands/layout/NavigationHeader';
import { ImpersonationStatusClient } from '@/components/islands/layout/ImpersonationStatusClient';

const FooterIsland = dynamic(() => import('@/components/islands/layout/FooterIsland'));

interface LayoutAuthState {
    session: ExtendedSession | null;
    canAccessBeheer: boolean;
    impersonation: ImpersonationInfo | null;
}

const getLayoutAuthState = cache(async (): Promise<LayoutAuthState> => {
    try {
        const session = await getEnrichedSession();
        if (!session?.user) {
            return { session: null, canAccessBeheer: false, impersonation: null };
        }

        const access = await checkBeheerAccess().catch(() => null);
        return {
            session,
            canAccessBeheer: Boolean(access?.isAuthorized),
            impersonation: access?.impersonation ?? null,
        };
    } catch (error) {
        safeConsoleError('[layout.tsx][getLayoutAuthState] ', error);
        return { session: null, canAccessBeheer: false, impersonation: null };
    }
});

const getCachedFooterDocuments = unstable_cache(
    async () => getDocumenten(),
    ['layout:footer:documents'],
    { revalidate: 300 }
);

const getCachedFooterCommittees = unstable_cache(
    async () => getCommittees(),
    ['layout:footer:committees'],
    { revalidate: 300 }
);

export const viewport: Viewport = {
    themeColor: [
        { media: '(prefers-color-scheme: light)', color: BRAND_COLORS.lightSurface },
        { media: '(prefers-color-scheme: dark)', color: BRAND_COLORS.darkBase },
    ],
    viewportFit: 'cover'
};

export const metadata: Metadata = {
    metadataBase: new URL(process.env.PUBLIC_URL || 'https://salvemundi.nl'),
    title: {
        default: 'Salve Mundi | Studievereniging Fontys ICT',
        template: '%s | Salve Mundi'
    },
    description: 'Salve Mundi is de studievereniging voor Fontys ICT in Eindhoven. Ontdek onze activiteiten, commissies en word lid!',
    keywords: ['Fontys ICT', 'Studievereniging', 'Eindhoven', 'Salve Mundi', 'Studenten'],
    authors: [{ name: 'Salve Mundi ICT Commissie' }],
    creator: 'Salve Mundi',
    publisher: 'Salve Mundi',
    icons: {
        icon: [
            {
                url: '/favicon-light.png',
                type: 'image/png',
                sizes: '64x64',
                media: '(prefers-color-scheme: light)',
            },
            {
                url: '/favicon-dark.png',
                type: 'image/png',
                sizes: '64x64',
                media: '(prefers-color-scheme: dark)',
            },
            {
                url: '/favicon.svg',
                type: 'image/svg+xml',
                sizes: 'any',
            },
        ],
        apple: [
            {
                url: '/img/icons/apple-icon-180.png',
                sizes: '180x180',
                type: 'image/png',
            },
        ],
    },
    appleWebApp: {
        capable: true,
        statusBarStyle: 'black-translucent',
        title: 'Salve Mundi'
    },
    openGraph: {
        type: 'website',
        locale: 'nl_NL',
        url: 'https://salvemundi.nl',
        siteName: 'Salve Mundi',
        title: 'Salve Mundi | Studievereniging Fontys ICT',
        description: 'Salve Mundi is de studievereniging voor Fontys ICT in Eindhoven. Ontdek onze activiteiten, commissies en word lid!',
    },
    twitter: {
        card: 'summary_large_image',
        title: 'Salve Mundi | Studievereniging Fontys ICT',
        description: 'De officiële studievereniging van Fontys ICT Eindhoven.',
    }
};

const poppins = localFont({
    variable: '--font-poppins',
    display: 'swap',
    preload: false,
    src: [
        { path: '../../public/fonts/poppins/Poppins-Thin.ttf', weight: '100', style: 'normal' },
        { path: '../../public/fonts/poppins/Poppins-ExtraLight.ttf', weight: '200', style: 'normal' },
        { path: '../../public/fonts/poppins/Poppins-Light.ttf', weight: '300', style: 'normal' },
        { path: '../../public/fonts/poppins/Poppins-Regular.ttf', weight: '400', style: 'normal' },
        { path: '../../public/fonts/poppins/Poppins-Medium.ttf', weight: '500', style: 'normal' },
        { path: '../../public/fonts/poppins/Poppins-SemiBold.ttf', weight: '600', style: 'normal' },
        { path: '../../public/fonts/poppins/Poppins-Bold.ttf', weight: '700', style: 'normal' },
        { path: '../../public/fonts/poppins/Poppins-ExtraBold.ttf', weight: '800', style: 'normal' },
        { path: '../../public/fonts/poppins/Poppins-ExtraBoldItalic.ttf', weight: '800', style: 'italic' },
        { path: '../../public/fonts/poppins/Poppins-Black.ttf', weight: '900', style: 'normal' },
        { path: '../../public/fonts/poppins/Poppins-BlackItalic.ttf', weight: '900', style: 'italic' },
    ],
});

export default async function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
    const nonce = (await headers().catch(() => null))?.get('x-nonce') ?? undefined;

    return (
        <html lang="nl" {...mantineHtmlProps}>
            <head>
                <ColorSchemeScript defaultColorScheme="dark" nonce={nonce} />
            </head>
            <body className={`${poppins.variable} flex min-h-screen flex-col font-sans antialiased`}>
                <MantineAppProvider>
                    <ImpersonationWrapper />
                    <HeaderWrapper nonce={nonce} />
                    <Box
                        component="main"
                        style={{
                            display: 'flex',
                            flexGrow: 1,
                            flexDirection: 'column',
                            paddingTop: 'calc(var(--header-total-height, 80px) + env(safe-area-inset-top, 0px))',
                        }}
                    >
                        {children}
                        <FooterWrapper />
                    </Box>
                </MantineAppProvider>
            </body>
        </html>
    );
}

async function ImpersonationWrapper() {
    const { impersonation } = await getLayoutAuthState();
    return <ImpersonationStatusClient initialImpersonation={impersonation} />;
}

async function HeaderWrapper({ nonce }: { nonce?: string }) {
    let disabledRoutes: string[] = [];
    const authState = await getLayoutAuthState();
    try {
        disabledRoutes = await getCachedDisabledRoutes();
    } catch (error) {
        safeConsoleError('[layout.tsx][HeaderWrapper] ', error);
    }

    return (
        <NavigationHeader
            disabledRoutes={disabledRoutes}
            initialSession={authState.session}
            canAccessBeheer={authState.canAccessBeheer}
            nonce={nonce}
        />
    );
}

async function FooterWrapper() {
    let documents: Awaited<ReturnType<typeof getDocumenten>> = [];
    let disabledRoutes: string[] = [];
    let committees: Awaited<ReturnType<typeof getCommittees>> = [];
    const authState = await getLayoutAuthState();

    try {
        const results = await Promise.all([
            getCachedFooterDocuments(),
            getCachedDisabledRoutes(),
            getCachedFooterCommittees(),
        ]);
        documents = results[0];
        disabledRoutes = results[1];
        committees = results[2];
    } catch (error) {
        safeConsoleError('[layout.tsx][FooterWrapper] ', error);
    }

    return (
        <Box mt="auto" w="100%">
            <FooterIsland
                documents={documents}
                disabledRoutes={disabledRoutes}
                committees={committees}
                initialIsAuthenticated={Boolean(authState.session?.user)}
            />
        </Box>
    );
}