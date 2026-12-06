'use server';

import { toggleFeatureFlag } from '@/server/actions/beheer/beheer-utils.actions';

export async function toggleWebshopVisibility(): Promise<{ success: boolean; show?: boolean; error?: string }> {
    return toggleFeatureFlag(
        '/merch',
        'Webshop',
        'De webshop is momenteel gesloten.',
        ['/beheer/webshop'],
        { requireVisibilityPermission: false }
    );
}
