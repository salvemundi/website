import 'server-only';
import { notFound } from 'next/navigation';
import { requireBeheerFeature, type BeheerFeatureAccess } from '@/server/auth/auth-utils';
import type { BeheerFeature } from '@salvemundi/validations/permissions';

/**
 * Enforces server-side feature authorization directly inside `/beheer` page Server Components
 * (defense-in-depth alongside layout `BeheerGuard`), failing closed via `notFound()`.
 */
export async function guardBeheerPage(
    feature: BeheerFeature,
    options?: { requireLeader?: boolean }
): Promise<BeheerFeatureAccess> {
    try {
        const access = await requireBeheerFeature(feature);
        if (options?.requireLeader && !access.isLeader) {
            notFound();
        }
        return access;
    } catch {
        notFound();
    }
}
