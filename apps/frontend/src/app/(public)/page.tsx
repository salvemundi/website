import { getHeroBanners, getUpcomingActiviteiten, getSponsors } from '@/server/actions/public/home.actions';
import { HeroIsland } from '@/components/islands/layout/HeroIsland';
import { ActiviteitenSection } from '@/components/ui/activiteiten/ActiviteitenSection';
import { WhySalveMundiSection } from '@/components/ui/membership/WhySalveMundiSection';
import { JoinSectionIsland } from '@/components/islands/membership/JoinSectionIsland';
import { SponsorsSection } from '@/components/ui/layout/SponsorsSection';

import { PwaInstallIsland } from '@/components/islands/layout/PwaInstallIsland';

import PublicPageShell from '@/components/ui/layout/PublicPageShell';
import { PublicSection } from '@/shared/ui/PublicSection';
import type { Metadata } from 'next';

export const metadata: Metadata = {
    title: 'Home | Salve Mundi',
    description: 'Dé studievereniging voor Fontys-ICT-studenten in Eindhoven. Ontmoet nieuwe mensen, bouw aan je netwerk en maak het meeste van je studententijd.'
};

import { unstable_cache } from 'next/cache';
import { connection } from 'next/server';
import { getEnrichedSession } from '@/server/auth/auth-utils';
import { isActiveMember } from '@salvemundi/validations';
import {
    getCachedPublicConversionStats,
    resolveActivitySignupCount,
} from '@/server/queries/activiteiten/public-conversion.queries';
import { safeConsoleError } from '@/server/utils/logger';

const getCachedHomeData = unstable_cache(
    async () => Promise.all([
        getHeroBanners(),
        getUpcomingActiviteiten(4),
        getSponsors(),
    ]),
    ['home:public-data'],
    { revalidate: 60 }
);

export default async function HomePage() {
    return (
        <PublicPageShell>
            <HomeContent />
        </PublicPageShell>
    );
}

async function HomeContent() {
    await connection();

    let banners: Awaited<ReturnType<typeof getHeroBanners>> = [];
    let activities: Awaited<ReturnType<typeof getUpcomingActiviteiten>> = [];
    let sponsors: Awaited<ReturnType<typeof getSponsors>> = [];
    let conversionStats: Awaited<ReturnType<typeof getCachedPublicConversionStats>> = {
        eventSignupCounts: {},
        pubCrawlTicketCounts: {},
        intro: {
            studentSignupsOpen: false,
            signupCount: 0,
            startDate: null,
        },
    };
    const session = await getEnrichedSession().catch(() => null);

    try {
        [[banners, activities, sponsors], conversionStats] = await Promise.all([
            getCachedHomeData(),
            getCachedPublicConversionStats(),
        ]);
    } catch (error) {
        safeConsoleError('[page.tsx][HomeContent] Critical data fetch error:', error);
        
        let errorMessage = 'Er is een onverwachte fout opgetreden bij het laden van de homepagina. Probeer het later opnieuw.';
        if (error instanceof Error) {
            errorMessage = error.message;
        } else if (error && typeof error === 'object' && 'message' in error && typeof error.message === 'string') {
            errorMessage = error.message;
        }
        
        throw new Error(errorMessage);
    }

    const enrichedActivities = activities.map((activity) => ({
        ...activity,
        signup_count: resolveActivitySignupCount(activity.id, conversionStats, activity.signup_count),
    }));

    return (
        <>
            <PublicSection pt={{ base: 'sm', md: 'lg' }}>
                <HeroIsland
                    banners={banners}
                    activiteiten={enrichedActivities}
                    introStatus={conversionStats.intro}
                    initialIsAuthenticated={Boolean(session?.user)}
                />
            </PublicSection>
            <PublicSection>
                <ActiviteitenSection
                    activities={enrichedActivities}
                    isMember={isActiveMember(session?.user)}
                />
            </PublicSection>
            <PublicSection>
                <WhySalveMundiSection />
            </PublicSection>
            <PublicSection>
                <JoinSectionIsland serverUser={session?.user ?? null} />
            </PublicSection>
            <PublicSection>
                <SponsorsSection sponsors={sponsors} />
            </PublicSection>
            <PwaInstallIsland />
        </>
    );
}
