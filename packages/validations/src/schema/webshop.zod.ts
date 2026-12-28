import { z } from 'zod';
import { createSelectSchema } from 'drizzle-zod';
import { webshop_products as webshop_productsTable, webshop_product_variants as webshop_product_variantsTable, webshop_product_media as webshop_product_mediaTable, webshop_drop_windows as webshop_drop_windowsTable, webshop_preorders as webshop_preordersTable, webshop_preorder_lines as webshop_preorder_linesTable } from '@salvemundi/db/schema';
import {
    webshopProductTypeSchema,
    webshopDropWindowStatusSchema,
    webshopPreorderStatusSchema,
    webshopCustomFieldsSchema,
    webshopCustomFieldValuesSchema,
} from '../forms/webshop.forms';
export {
    webshopProductTypeSchema,
    webshopDropWindowStatusSchema,
    webshopPreorderStatusSchema,
    webshopCustomFieldDefSchema,
    webshopCustomFieldsSchema,
    webshopCustomFieldValuesSchema,
    webshopCatalogFilterSchema,
    webshopPreorderLineFormSchema,
    webshopPreorderFormSchema,
} from '../forms/webshop.forms';
export type {
    WebshopProductType,
    WebshopDropWindowStatus,
    WebshopPreorderStatus,
    WebshopCustomFieldDef,
    WebshopCustomFieldValue,
    WebshopCatalogFilter,
    WebshopPreorderLineForm,
    WebshopPreorderForm,
} from '../forms/webshop.forms';

const selectWebshopProductsSchema = createSelectSchema(webshop_productsTable);
const selectWebshopProductVariantsSchema = createSelectSchema(webshop_product_variantsTable);
const selectWebshopProductMediaSchema = createSelectSchema(webshop_product_mediaTable);
const selectWebshopDropWindowsSchema = createSelectSchema(webshop_drop_windowsTable);
const selectWebshopPreordersSchema = createSelectSchema(webshop_preordersTable);
const selectWebshopPreorderLinesSchema = createSelectSchema(webshop_preorder_linesTable);

export const webshopProductSchema = selectWebshopProductsSchema.extend({
    type: webshopProductTypeSchema,
    custom_fields: webshopCustomFieldsSchema.nullable().catch(null),
});
export type WebshopProduct = z.infer<typeof webshopProductSchema>;

export const webshopProductVariantSchema = selectWebshopProductVariantsSchema;
export type WebshopProductVariant = z.infer<typeof webshopProductVariantSchema>;

export const webshopProductMediaSchema = selectWebshopProductMediaSchema.extend({
    asset_type: z.string().nullable().optional(),
});
export type WebshopProductMedia = z.infer<typeof webshopProductMediaSchema>;

export const webshopDropWindowSchema = selectWebshopDropWindowsSchema.extend({
    status: webshopDropWindowStatusSchema.nullable(),
});
export type WebshopDropWindow = z.infer<typeof webshopDropWindowSchema>;

// Catalogus item as returned by the public catalogus/productdetail query: product + its media, variants and drop window.
export const webshopCatalogProductSchema = webshopProductSchema.extend({
    media: z.array(webshopProductMediaSchema),
    variants: z.array(webshopProductVariantSchema),
    drop_window: webshopDropWindowSchema.nullable(),
});
export type WebshopCatalogProduct = z.infer<typeof webshopCatalogProductSchema>;

export const webshopPreorderSchema = selectWebshopPreordersSchema.extend({
    status: webshopPreorderStatusSchema.nullable(),
});
export type WebshopPreorder = z.infer<typeof webshopPreorderSchema>;

export const webshopPreorderLineSchema = selectWebshopPreorderLinesSchema.extend({
    custom_field_values: webshopCustomFieldValuesSchema.nullable().catch(null),
});
export type WebshopPreorderLine = z.infer<typeof webshopPreorderLineSchema>;
