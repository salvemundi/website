'use server';

import { toggleFeatureFlag } from '@/server/actions/beheer/beheer-utils.actions';

export async function toggleCoboVisibility() {
    return await toggleFeatureFlag(
        '/cobo',
        'cobo_registration',
        'De CoBo pagina en inschrijvingen zijn momenteel gesloten.',
        ['/cobo', '/beheer/cobo']
    );
}
