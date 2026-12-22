import { redirect } from 'next/navigation';
import { buildLegacyActivityRedirectUrl } from '@/lib/reis';

interface PageProps {
    params: Promise<{ id: string }>;
    searchParams: Promise<{ t?: string }>;
}

export default async function ReisActiviteitRedirect({ params, searchParams }: PageProps) {
    const [{ id }, sParams] = await Promise.all([params, searchParams]);
    redirect(buildLegacyActivityRedirectUrl(id, sParams.t));
}
