import { z } from 'zod';
import { createInsertSchema } from 'drizzle-zod';
import { webshop_drop_windows as webshop_drop_windowsTable, webshop_products as webshop_productsTable, webshop_product_media as webshop_product_mediaTable, webshop_product_variants as webshop_product_variantsTable } from '@salvemundi/db/schema';
import { webshopCustomFieldsSchema } from './webshop.zod';

const insertWebshopDropWindowsSchema = createInsertSchema(webshop_drop_windowsTable);
const insertWebshopProductsSchema = createInsertSchema(webshop_productsTable);
const insertWebshopProductMediaSchema = createInsertSchema(webshop_product_mediaTable);
const insertWebshopProductVariantsSchema = createInsertSchema(webshop_product_variantsTable);

export const webshopDropWindowBeheerSchema = insertWebshopDropWindowsSchema.extend({
    id: z.coerce.number().int().optional(),
    name: z.string().min(1, 'Naam is verplicht'),
    status: z.enum(['draft', 'open', 'closed']).default('draft'),
    opens_at: z.preprocess((value) => {
        if (value === null || value === undefined || value === '') return null;
        return typeof value === 'string' ? value : typeof value === 'number' || typeof value === 'boolean' ? String(value) : null;
    }, z.string().nullable().optional()),
    closes_at: z.string().min(1, 'Sluitdatum is verplicht'),
});
export type WebshopDropWindowBeheer = z.infer<typeof webshopDropWindowBeheerSchema>;

export const webshopProductBeheerSchema = insertWebshopProductsSchema.extend({
    id: z.coerce.number().int().optional(),
    drop_window_id: z.coerce.number().int().nullable().optional(),
    type: z.enum(['clothing', 'item']),
    name: z.string().min(1, 'Naam is verplicht'),
    slug: z.string().min(1, 'Slug is verplicht').regex(/^[a-z0-9-]+$/, 'Slug mag alleen kleine letters, cijfers en streepjes bevatten'),
    description: z.preprocess((value) => {
        if (value === null || value === undefined) return value;
        if (value === '') return null;
        return typeof value === 'string' ? value : typeof value === 'number' || typeof value === 'boolean' ? String(value) : null;
    }, z.string().nullable().optional()),
    price: z.coerce.number().positive('Prijs moet groter dan 0 zijn'),
    max_orders: z.preprocess((value) => (value === '' || value === null || value === undefined) ? null : value, z.coerce.number().int().positive('Limiet moet groter dan 0 zijn').nullable()).optional(),
    stock_quantity: z.preprocess((value) => (value === '' || value === null || value === undefined) ? null : value, z.coerce.number().int().nonnegative('Voorraad kan niet negatief zijn').nullable()).optional(),
    is_active: z.any().transform(value => !!value),
    display_order: z.coerce.number().int().nullable().optional(),
    custom_fields: webshopCustomFieldsSchema.nullable().optional(),
});
export type WebshopProductBeheer = z.infer<typeof webshopProductBeheerSchema>;

export const webshopProductVariantBeheerSchema = insertWebshopProductVariantsSchema.extend({
    id: z.coerce.number().int().optional(),
    product_id: z.coerce.number().int(),
    size: z.string().nullable().optional(),
    color: z.string().nullable().optional(),
    sku: z.string().nullable().optional(),
    is_active: z.any().transform(value => !!value),
    display_order: z.coerce.number().int().nullable().optional(),
    // NULL = unlimited stock for this size/color, 0 = sold out.
    stock_quantity: z.preprocess((value) => (value === '' || value === null || value === undefined) ? null : value, z.coerce.number().int().nonnegative('Voorraad kan niet negatief zijn').nullable()).optional(),
});
export type WebshopProductVariantBeheer = z.infer<typeof webshopProductVariantBeheerSchema>;

export const webshopProductMediaBeheerSchema = insertWebshopProductMediaSchema.extend({
    id: z.coerce.number().int().optional(),
    product_id: z.coerce.number().int(),
    asset: z.string().min(1, 'Media is verplicht'),
    display_order: z.coerce.number().int().nullable().optional(),
});
export type WebshopProductMediaBeheer = z.infer<typeof webshopProductMediaBeheerSchema>;

export const webshopPreorderStatusUpdateSchema = z.object({
    id: z.coerce.number().int(),
    status: z.enum(['awaiting_deposit', 'completed', 'cancelled']),
});
export type WebshopPreorderStatusUpdate = z.infer<typeof webshopPreorderStatusUpdateSchema>;
