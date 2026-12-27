import { type Redis } from 'ioredis';
import { eq } from 'drizzle-orm';
import * as schema from '@salvemundi/db/schema';
import { cancelWebshopPreorderAndRestoreStock } from '@salvemundi/db/webshop-stock';
import type { db as dbType } from '@salvemundi/db';
import { DirectusRetryService } from './directus-retry.service.js';
import { resolveRegistrationStatusUpdate } from './registration-status.utils.js';
import { type FastifyBaseLogger } from 'fastify';

export interface RegistrationUpdateMetadata {
    registrationId: string | number;
    registrationType: string;
    status?: string;
    paymentType?: string;
}

const COLLECTION_MAP = new Map<string, string>([
    ['event_signup', 'event_signups'],
    ['pub_crawl_signup', 'pub_crawl_signups'],
    ['trip_signup', 'trip_signups'],
    ['webshop_preorder', 'webshop_preorders']
]);

export class RegistrationService {
    static async updateStatus(
        db: typeof dbType,
        redis: Redis,
        metadata: RegistrationUpdateMetadata,
        log: FastifyBaseLogger
    ) {
        const { registrationId, registrationType, paymentType, status } = metadata;

        if (!registrationId || !registrationType) {
            log.warn({ registrationId, registrationType }, '[registration.service.ts][updateStatus] Missing ID or Type for status update');
            return;
        }

        const targetCollection = COLLECTION_MAP.get(registrationType);
        if (!targetCollection) {
            log.warn(`[registration.service.ts][updateStatus] Unknown registration type: ${registrationType}`);
            return;
        }

        const targetStatus = status || 'paid';
        const resolved = resolveRegistrationStatusUpdate({
            registrationType,
            targetStatus,
            paymentType,
        });

        if (resolved.action === 'skip' || !resolved.updateData) {
            log.info(
                { registrationId, registrationType, status: targetStatus },
                `[registration.service.ts][updateStatus] ${resolved.skipReason ?? 'Skipped update'}`
            );
            return;
        }

        const updateData = resolved.updateData;

        try {
            if (targetCollection === 'webshop_preorders' && updateData.status === 'cancelled') {
                const cancelResult = await cancelWebshopPreorderAndRestoreStock(db, Number(registrationId));
                log.info(
                    {
                        registrationId,
                        cancelled: cancelResult.cancelled,
                        restoredLines: cancelResult.restoredLines,
                    },
                    `[registration.service.ts][updateStatus] Atomic webshop_preorders cancellation processed for ${registrationId}`
                );

                if (cancelResult.cancelled && resolved.shouldQueueDirectusRetry) {
                    await DirectusRetryService.queueUpdate(redis, targetCollection, registrationId, updateData);
                    log.info(`[registration.service.ts][updateStatus] Queued Directus update for ${targetCollection} ${registrationId}`);
                }
                return;
            }

            let schemaTable;
            switch (targetCollection) {
                case 'event_signups':
                    schemaTable = schema.event_signups;
                    break;
                case 'pub_crawl_signups':
                    schemaTable = schema.pub_crawl_signups;
                    break;
                case 'trip_signups':
                    schemaTable = schema.trip_signups;
                    break;
                case 'webshop_preorders':
                    schemaTable = schema.webshop_preorders;
                    break;
                default:
                    throw new Error(`Unknown collection: ${targetCollection}`);
            }

            await db.update(schemaTable)
                .set(updateData)
                .where(eq(schemaTable.id, Number(registrationId)));

            log.info(`[registration.service.ts][updateStatus] Direct SQL update success for ${targetCollection} ${registrationId}`);

            if (resolved.shouldQueueDirectusRetry) {
                await DirectusRetryService.queueUpdate(redis, targetCollection, registrationId, updateData);
                log.info(`[registration.service.ts][updateStatus] Queued Directus update for ${targetCollection} ${registrationId}`);
            }
        } catch (error) {
            log.error(error, `[registration.service.ts][updateStatus] Failed to update registration ${registrationId}`);
            throw error;
        }
    }
}
