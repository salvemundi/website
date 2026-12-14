import type { Metadata } from 'next';
import CouponManagementIsland from '@/components/islands/beheer/coupons/CouponManagementIsland';
import { getCoupons } from '@/server/queries/coupon/beheer-coupon.queries';
import { guardBeheerPage } from '@/server/auth/beheer-page-guard';

export const metadata: Metadata = {
    title: 'Coupons Beheer | SV Salve Mundi'
};

async function CouponDataLoader() {
    const coupons = await getCoupons();
    return <CouponManagementIsland initialCoupons={coupons} />;
}

export default async function BeheerCouponsPage() {
    await guardBeheerPage('coupons');
    return <CouponDataLoader />;
}
