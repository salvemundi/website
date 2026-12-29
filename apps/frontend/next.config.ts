import type { NextConfig } from 'next';
import withSerwistInit from '@serwist/next';
import withBundleAnalyzer from '@next/bundle-analyzer';

process.env.SERWIST_SUPPRESS_TURBOPACK_WARNING = '1';

const nextConfig: NextConfig = {
    transpilePackages: ['@salvemundi/db', '@salvemundi/validations', '@salvemundi/logging'],
    serverExternalPackages: ['sharp'],
    experimental: {
        serverSourceMaps: false,
        optimizePackageImports: ['lucide-react', '@mantine/core', '@mantine/charts', '@mantine/dates', '@mantine/hooks', '@mantine/notifications'],
        serverActions: {
            bodySizeLimit: '20mb'
        },
        // The proxy layer (src/proxy.ts) buffers request bodies before they reach
        // server actions; without raising this too, uploads above its own default
        // cap get silently truncated, which server actions then see as a corrupt
        // multipart body ("Unexpected end of form") even though bodySizeLimit above
        // is high enough. Both need to allow at least image (5MB) + document (10MB).
        proxyClientMaxBodySize: '20mb'
    },
    devIndicators: false,
    output: 'standalone',
    // The image build sets this: CI already checks types with `bun run type-check`, which must pass before a deploy.
    typescript: { ignoreBuildErrors: process.env.SKIP_BUILD_TYPE_CHECK === '1' },
    poweredByHeader: false,
    cacheComponents: false,
    productionBrowserSourceMaps: false,
    turbopack: {},
    staticPageGenerationTimeout: 60,
    logging: false,
    images: {
        formats: ['image/webp'],
        minimumCacheTTL: 31536000,
        deviceSizes: [640, 750, 828, 1080, 1200, 1920],
        imageSizes: [16, 32, 48, 64, 96, 128, 256, 384],
        qualities: [75, 80, 90, 100],
        localPatterns: [
            { pathname: '/api/assets/**' },
            { pathname: '/img/**' },
        ],
    },
    async redirects() {
        return [
            {
                source: '/intro/qr-code',
                destination: '/qr-code',
                permanent: true,
            },
            {
                // Eerder geïmporteerde agenda-items verwijzen nog naar dit pad.
                source: '/mijn-tickets',
                destination: '/profiel/tickets',
                permanent: true,
            },
            {
                source: '/:path(declaratie|declareren)',
                destination: 'https://forms.cloud.microsoft/r/kN2T95wzRm',
                permanent: false,
            },
        ];
    },

    async headers() {
        return [
            {
                source: '/sw.js',
                headers: [
                    { key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' },
                ],
            },
            {
                source: '/manifest.webmanifest',
                headers: [
                    { key: 'Cache-Control', value: 'public, max-age=3600, stale-while-revalidate=86400' },
                ],
            },
            {
                source: '/img/:path*',
                headers: [{ key: 'Cache-Control', value: 'public, max-age=604800, must-revalidate' }],
            },
            {
                source: '/map/:path*',
                headers: [{ key: 'Cache-Control', value: 'public, max-age=604800, stale-while-revalidate=86400' }],
            },
        ];
    },
};

const withSerwist = withSerwistInit({
    swSrc: 'src/sw.ts',
    swDest: 'public/sw.js',
    disable: process.env.NODE_ENV !== 'production',
    exclude: [
        /\.map$/,
        /react-loadable-manifest\.json$/,
        /build-manifest\.json$/,
        /middleware-manifest\.json$/,
    ],
});

const withAnalyzer = withBundleAnalyzer({
    enabled: process.env.ANALYZE === 'true',
    openAnalyzer: false
});

export default withAnalyzer(withSerwist(nextConfig));