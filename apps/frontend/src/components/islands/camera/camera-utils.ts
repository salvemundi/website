import type { CameraEventOption, CameraRequestStatus } from '@salvemundi/validations';
import { formatDate } from '@/shared/lib/utils/date';
export { parseNlDate } from '@/lib/utils/date-utils';

export const STATUS_LABEL: Record<CameraRequestStatus, string> = {
    requested: 'Aangevraagd',
    approved: 'Goedgekeurd',
    rejected: 'Afgewezen',
    cancelled: 'Geannuleerd',
};

export function formatCameraEventOptionLabel(ev: CameraEventOption): string {
    const suffix = ev.status === 'draft' ? ' - concept' : ev.status === 'scheduled' ? ' - gepland' : '';
    return `${ev.name} (${formatDate(ev.start_date, 'd MMM yyyy')})${suffix}`;
}
