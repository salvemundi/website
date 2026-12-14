import { unstable_noStore as noStore } from 'next/cache';
import { getPubCrawlEvents, getKroegentochtSettings, getPubCrawlSignups } from '@/server/actions/beheer/kroegentocht/beheer-kroegentocht-core.actions';
import KroegentochtManagementIsland from '@/components/islands/beheer/KroegentochtManagementIsland';
import { selectPubCrawlEvent } from '@/lib/utils/pub-crawl-event';
import { guardBeheerPage } from '@/server/auth/beheer-page-guard';

export const metadata = {
    title: 'Kroegentocht Beheer | Salve Mundi',
    description: 'Beheer aanmeldingen en instellingen voor de Kroegentocht.'
};

export default async function KroegentochtPage() {
    noStore();
    await guardBeheerPage('kroegentocht');

    const [events, settings] = await Promise.all([
        getPubCrawlEvents().catch(() => []),
        getKroegentochtSettings().catch(() => ({ show: true }))
    ]);

    const initialEvent = selectPubCrawlEvent(events);
    const initialSignups = initialEvent ? await getPubCrawlSignups(Number(initialEvent.id)).catch(() => []) : [];

    return (
        <KroegentochtManagementIsland
            initialEvents={events}
            initialSettings={settings}
            initialSignups={initialSignups}
        />
    );
}

