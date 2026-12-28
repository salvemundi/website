import type { IconName } from '@/lib/utils/icons';

export const ROUTES = {
    HOME: '/',
    INTRO: '/intro',
    INTRO_QR_CODE: '/qr-code',
    MEMBERSHIP: '/lidmaatschap',
    ACTIVITIES: '/activiteiten',
    COMMITTEES: '/commissies',
    CLUBS: '/clubs',
    PUB_CRAWL: '/kroegentocht',
    TRIP: '/reis',
    MERCH: '/merch',
    CONTACT: '/contact',
    ACCOUNT: '/profiel',
    MY_TICKETS: '/profiel/tickets',
    WRAPPED: '/profiel/wrapped',
    STICKERS: '/stickers',
    SAFE_HAVENS: '/safe-havens',
    BEHEER: '/beheer',
    BIJBANENBANK: '/bijbanenbank',
    COBO: '/cobo',
    PIZZA: '/pizza',
    CAMERA: '/camera',
    QR_GENERATOR: '/qr-generator'
} as const;

export interface SiteRoute {
    name: string;
    href: (typeof ROUTES)[keyof typeof ROUTES];
    icon: IconName;
}

const SITE_ROUTES: readonly SiteRoute[] = [
    { name: 'Home', href: ROUTES.HOME, icon: 'Home' },
    { name: 'Lidmaatschap', href: ROUTES.MEMBERSHIP, icon: 'User' },
    { name: 'Activiteiten', href: ROUTES.ACTIVITIES, icon: 'CalendarDays' },
    { name: 'Commissies', href: ROUTES.COMMITTEES, icon: 'Users' },
    { name: 'Safe Havens', href: ROUTES.SAFE_HAVENS, icon: 'Shield' },
    { name: 'Contact', href: ROUTES.CONTACT, icon: 'Mail' },
    { name: 'Intro', href: ROUTES.INTRO, icon: 'Sparkles' },
    { name: 'Merch', href: ROUTES.MERCH, icon: 'Shirt' },
    { name: 'Clubs', href: ROUTES.CLUBS, icon: 'Users' },
    { name: 'Kroegentocht', href: ROUTES.PUB_CRAWL, icon: 'Beer' },
    { name: 'CoBo', href: ROUTES.COBO, icon: 'Wine' },
    { name: 'Reis', href: ROUTES.TRIP, icon: 'Map' },
    { name: 'Stickers', href: ROUTES.STICKERS, icon: 'MapPin' },
    { name: 'Bijbanenbank', href: ROUTES.BIJBANENBANK, icon: 'Briefcase' },
    { name: 'QR-generator', href: ROUTES.QR_GENERATOR, icon: 'QrCode' },
];

export function getPublicNavRoutes(disabledRoutes: string[] = []): SiteRoute[] {
    const normalizedDisabled = new Set(
        disabledRoutes.map((r) => {
            const trimmed = r.trim().toLowerCase();
            if (trimmed === '/') return '/';
            const withSlash = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
            return withSlash.endsWith('/') ? withSlash.slice(0, -1) : withSlash;
        })
    );

    return SITE_ROUTES.filter((route) => !normalizedDisabled.has(route.href.toLowerCase()));
}

export const PUBLIC_ROUTES: string[] = [
    ...SITE_ROUTES.map((route) => route.href),
    ROUTES.INTRO_QR_CODE,
    '/kroegentocht-scanner',
    '/api/assets',
    '/api/client-errors',
    '/api/intro/planning.ics',
    '/api/activiteiten/ics',
    '/api/camera/ics',
    '/api/kroegentocht/tickets',
    '/map',
    '/404'
];