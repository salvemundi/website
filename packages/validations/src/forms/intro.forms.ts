import { z } from 'zod';
import { dateOfBirthSchema, phoneNumberSchema } from '../schema/shared.zod';

export const introSignupFormSchema = z.object({
    voornaam: z.string().min(1, 'Voornaam is verplicht'),
    tussenvoegsel: z.string().optional(),
    achternaam: z.string().min(1, 'Achternaam is verplicht'),
    geboortedatum: dateOfBirthSchema,
    email: z.string().email('Ongeldig e-mailadres'),
    telefoonnummer: phoneNumberSchema,
    favorieteGif: z.string().url('Ongeldige URL').optional().or(z.literal('')),
    website: z.string().optional(),
});

export type IntroSignupForm = z.infer<typeof introSignupFormSchema>;

export const introParentSignupFormSchema = z.object({
    telefoonnummer: phoneNumberSchema,
    motivation: z.string().min(1, 'Motivatie is verplicht'),
});

export type IntroParentSignupForm = z.infer<typeof introParentSignupFormSchema>;

export const introGalleryUpdateSchema = z.object({
    alt: z.string().trim().max(255).nullable().optional(),
    sort_order: z.coerce.number().int().min(0).optional(),
});

export const introGalleryReorderSchema = z.object({
    orderedIds: z.array(z.coerce.number().int().positive()).min(1),
});

export const introGroupAttendanceStatusEnum = z.enum(['not_reported', 'present', 'went_home', 'home', 'staying_out']);
export type IntroGroupAttendanceStatus = z.infer<typeof introGroupAttendanceStatusEnum>;
