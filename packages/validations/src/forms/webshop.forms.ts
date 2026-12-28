import { z } from 'zod';
import { phoneNumberSchema } from '../schema/shared.zod';

export const webshopProductTypeSchema = z.enum(['clothing', 'item']);
export type WebshopProductType = z.infer<typeof webshopProductTypeSchema>;

export const webshopDropWindowStatusSchema = z.enum(['draft', 'open', 'closed']);
export type WebshopDropWindowStatus = z.infer<typeof webshopDropWindowStatusSchema>;

export const webshopPreorderStatusSchema = z.enum(['awaiting_deposit', 'completed', 'cancelled']);
export type WebshopPreorderStatus = z.infer<typeof webshopPreorderStatusSchema>;

export const webshopCustomFieldDefSchema = z.object({
    label: z.string().trim().min(1, 'Elk veld heeft een naam nodig').max(100),
    max_length: z.coerce.number().int().min(1, 'Max tekens moet minimaal 1 zijn').max(500, 'Max tekens is 500'),
});
export type WebshopCustomFieldDef = z.infer<typeof webshopCustomFieldDefSchema>;

export const webshopCustomFieldsSchema = z.array(webshopCustomFieldDefSchema).max(10, 'Maximaal 10 velden per product');

export const webshopCustomFieldValuesSchema = z.array(z.object({ label: z.string(), value: z.string() }));
export type WebshopCustomFieldValue = z.infer<typeof webshopCustomFieldValuesSchema>[number];

export const webshopCatalogFilterSchema = z.object({
    category: z.enum(['all', 'clothing', 'item']).default('all'),
});
export type WebshopCatalogFilter = z.infer<typeof webshopCatalogFilterSchema>;

export const webshopPreorderLineFormSchema = z.object({
    product_id: z.number().min(1, 'Product is verplicht'),
    variant_id: z.number().min(1).nullable().optional(),
    quantity: z.number().min(1, 'Aantal moet minimaal 1 zijn').max(10, 'Maximaal 10 stuks per regel'),
    custom_field_answers: z.array(z.string()).optional(),
});
export type WebshopPreorderLineForm = z.infer<typeof webshopPreorderLineFormSchema>;

export const webshopPreorderFormSchema = z.object({
    drop_window_id: z.number().min(0).nullable().optional(),
    lines: z.array(webshopPreorderLineFormSchema).min(1, 'Voeg minimaal 1 product toe'),
    first_name: z.string().min(1, 'Voornaam is verplicht'),
    last_name: z.string().min(1, 'Achternaam is verplicht'),
    email: z.string().email('Ongeldig e-mailadres'),
    phone_number: phoneNumberSchema,
    pickup_notes: z.string().optional().nullable(),
    terms_accepted: z.boolean().refine(value => value === true, {
        message: 'Je moet de voorwaarden accepteren.',
    }),
    website: z.string().optional(),
});
export type WebshopPreorderForm = z.infer<typeof webshopPreorderFormSchema>;
