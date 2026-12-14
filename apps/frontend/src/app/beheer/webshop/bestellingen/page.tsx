import type { Metadata } from 'next';
import BeheerWebshopPreordersIsland from '@/components/islands/beheer/webshop/BeheerWebshopPreordersIsland';
import { getBeheerPreorders } from '@/server/queries/webshop/beheer-webshop.queries';
import { guardBeheerPage } from '@/server/auth/beheer-page-guard';

export const metadata: Metadata = {
    title: 'Webshop Bestellingen | SV Salve Mundi'
};

export default async function BeheerWebshopPreordersPage() {
    await guardBeheerPage('webshop');
    const preorders = await getBeheerPreorders();

    return <BeheerWebshopPreordersIsland initialPreorders={preorders} />;
}
