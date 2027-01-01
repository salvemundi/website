import { z } from 'zod';

export const mollieWebhookSchema = z.object({
    id: z.string().startsWith('tr_'),
});

export const financeApprovePaymentSchema = z.object({
    mollieId: z.string().startsWith('tr_'),
});

export const financeStatusIdParamSchema = z.object({
    id: z.uuid(),
});

export const tripPaymentRequestSchema = z.object({
    signupId: z.coerce.number().int().positive('Ongeldige aanmelding'),
    tripId: z.coerce.number().int().positive('Ongeldige reis'),
    paymentType: z.enum(['deposit', 'final'], { message: 'Ongeldig betaaltype' }),
    isConfirmedByUser: z.boolean().optional(),
});

export const financeCreatePaymentSchema = z.object({
    amount: z.number().finite().min(0),
    description: z.string().trim().min(1),
    productName: z.string().trim().min(1).optional(),
    registrationId: z.union([z.string(), z.number()]).optional(),
    registrationType: z.string().trim().min(1).optional(),
    email: z.email().optional(),
    firstName: z.string().trim().min(1).optional(),
    lastName: z.string().trim().optional(),
    phoneNumber: z.string().trim().optional().nullable(),
    dateOfBirth: z.string().trim().optional().nullable(),
    isContribution: z.boolean().optional(),
    isNewMember: z.boolean().optional(),
    userId: z.uuid().optional().nullable(),
    redirectUrl: z.url({ protocol: /^https?$/ }),
    couponCode: z.string().trim().optional().nullable(),
    paymentType: z.string().trim().min(1).optional(),
    webhookUrl: z.url({ protocol: /^https?$/ }).optional(),
    idempotencyKey: z.string().trim().min(1).optional(),
});

export const paymentIntentSchema = z.object({
    amount: z.number().positive(),
    description: z.string(),
});

export const molliePaymentMetadataSchema = z.object({
    registrationId: z.union([z.string(), z.number()]).optional(),
    registrationType: z.string().optional(),
    userId: z.string().uuid().optional().nullable(),
    email: z.string().email().optional(),
    firstName: z.string().optional(),
    lastName: z.string().optional(),
    phoneNumber: z.string().optional(),
    dateOfBirth: z.string().optional(),
    isContribution: z.boolean().optional(),
    isNewMember: z.boolean().optional(),
    couponCode: z.string().optional().nullable(),
    paymentType: z.string().optional(),
});

export type MollieWebhook = z.infer<typeof mollieWebhookSchema>;
export type PaymentIntent = z.infer<typeof paymentIntentSchema>;
export type MolliePaymentMetadata = z.infer<typeof molliePaymentMetadataSchema>;
