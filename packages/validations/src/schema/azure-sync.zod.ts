import { z } from 'zod';

export const AZURE_SYNC_FIELDS = [
    'status',
    'membership_status',
    'membership_expiry',
    'originele_betaaldatum',
    'geboortedatum',
    'phone_number',
    'committees',
    'profile_photo',
] as const;

export type AzureSyncField = (typeof AZURE_SYNC_FIELDS)[number];

export const azureSyncFieldSchema = z.enum(AZURE_SYNC_FIELDS);

export const azureGroupOwnerSchema = z.object({
    userId: z.string().uuid()
});

export const azureSyncRunSchema = z.object({
    fields: z.array(azureSyncFieldSchema).optional(),
    forceLink: z.boolean().optional(),
    activeOnly: z.boolean().optional(),
    forceSyncPhotos: z.boolean().optional(),
    silent: z.boolean().optional(),
    sendExpiryEmails: z.boolean().optional(),
    convertUpn: z.boolean().optional(),
    ignoreGracePeriod: z.boolean().optional()
});

export type AzureSyncRunOptions = z.infer<typeof azureSyncRunSchema>;
