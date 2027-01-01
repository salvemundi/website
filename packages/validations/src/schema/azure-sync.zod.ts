import { z } from 'zod';
import { dateOfBirthSchema } from './shared.zod';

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
    userId: z.uuid()
});

export const azureUserIdParamSchema = z.object({
    userId: z.uuid()
});

export const azureEntraIdParamSchema = z.object({
    entraId: z.uuid()
});

export const azureProvisionUserSchema = z.object({
    email: z.email(),
    firstName: z.string().trim().min(1),
    lastName: z.string().trim().min(1),
    phoneNumber: z.string().trim().optional().nullable(),
    dateOfBirth: z.string().trim().optional().nullable(),
    paymentId: z.string().trim().optional().nullable(),
});

export const azureUpdateUserBodySchema = z.object({
    displayName: z.string().trim().min(1).optional(),
    phoneNumber: z.string().trim().min(1).optional().nullable(),
    dateOfBirth: dateOfBirthSchema.optional().nullable(),
    onlyIfDateOfBirthEmpty: z.boolean().optional(),
    membershipExpiry: z.string().trim().min(1).optional(),
    originalPaymentDate: z.string().trim().min(1).optional(),
    userPrincipalName: z.string().trim().min(1).optional(),
    mail: z.string().trim().min(1).optional(),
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
