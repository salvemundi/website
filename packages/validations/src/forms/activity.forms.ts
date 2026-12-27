import { z } from 'zod';
import { phoneNumberSchema } from '../schema/shared.zod';

export const signupCounterThresholdTypeSchema = z.enum(['count', 'percentage']);
export type SignupCounterThresholdType = z.infer<typeof signupCounterThresholdTypeSchema>;

export const eventSignupFormSchema = z.object({
    event_id: z.number(),
    name: z.string().min(1, 'Naam is verplicht'),
    email: z.string().email('Ongeldig e-mailadres'),
    phoneNumber: phoneNumberSchema.optional().or(z.literal('')),
    website: z.string().optional(),
});

export type EventSignupForm = z.infer<typeof eventSignupFormSchema>;
