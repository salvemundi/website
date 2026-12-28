import { type EventSignup } from '@salvemundi/validations/schema/activity.zod';
import { type PubCrawlSignup } from '@salvemundi/validations/schema/pub-crawl.zod';
import { type TripSignup } from '@salvemundi/validations/schema/trip.zod';

import { type PaymentStatus } from '@/shared/lib/payment-status';

export type { PaymentStatus };

export interface SignupStatusResult {
    status: PaymentStatus;
    signup?: EventSignup | PubCrawlSignup | TripSignup | { id: number | string | null };
    isMembership?: boolean;
    isTrip?: boolean;
    errorType?: string;
}
