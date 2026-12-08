import type { CameraEventOption, CameraRequestStatus } from '@salvemundi/validations';
import { formatDate } from '@/shared/lib/utils/date';

export const STATUS_LABEL: Record<CameraRequestStatus, string> = {
    requested: 'Aangevraagd',
    approved: 'Goedgekeurd',
    rejected: 'Afgewezen',
    cancelled: 'Geannuleerd',
};

export function parseNlDate(input: string): string | null {
    const trimmed = input.trim();
    const nlMatch = /^(\d{1,2})-(\d{1,2})-(\d{4})$/.exec(trimmed);
    if (nlMatch) {
        return `${nlMatch[3]}-${nlMatch[2].padStart(2, '0')}-${nlMatch[1].padStart(2, '0')}`;
    }
    const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
    return isoMatch ? trimmed : null;
}

export function formatCameraEventOptionLabel(ev: CameraEventOption): string {
    const suffix = ev.status === 'draft' ? ' – concept' : ev.status === 'scheduled' ? ' – gepland' : '';
    return `${ev.name} (${formatDate(ev.start_date, 'd MMM yyyy')})${suffix}`;
}
