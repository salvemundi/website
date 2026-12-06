'use server';

import { z } from 'zod';
import { revalidatePath } from 'next/cache';
import {
    fetchDropWindowByIdDb,
    fetchProductByIdDb,
    createDropWindowDb,
    updateDropWindowDb,
    deleteDropWindowDb,
    createProductDb,
    updateProductDb,
    deleteProductDb,
    fetchProductVariantsDb,
    createProductVariantDb,
    updateProductVariantDb,
    deleteProductVariantDb,
    fetchProductMediaDb,
    createProductMediaDb,
    deleteProductMediaDb,
} from '@/server/internal/webshop/webshop-product-db.utils';
import {
    webshopDropWindowBeheerSchema,
    webshopProductBeheerSchema,
    webshopProductVariantBeheerSchema,
    type WebshopProductVariantBeheer,
} from '@salvemundi/validations/schema/beheer-webshop.zod';
import { withBeheerAction, type ActionFieldErrors } from '@/server/actions/action-wrapper';
import { safeConsoleError } from '@/server/utils/logger';
import { uploadToDirectus } from '@/server/utils/media';

function revalidateWebshop(): void {
    revalidatePath('/beheer/webshop');
    revalidatePath('/merch');
}

type UploadWebshopMediaResult = {
    success: boolean;
    assetId?: string;
    assetType?: string;
    error?: string;
};

type SaveDropWindowResult = {
    success: boolean;
    error?: string;
    fieldErrors?: ActionFieldErrors;
};

type SimpleWebshopResult = { success: boolean; error?: string };

type SaveProductResult = {
    success: boolean;
    id?: number;
    error?: string;
    fieldErrors?: ActionFieldErrors;
};

const executeUploadWebshopMedia = withBeheerAction<FormData, FormData, UploadWebshopMediaResult>({
    actionName: 'beheer-webshop-products.uploadWebshopMedia',
    feature: 'webshop',
    fallbackErrorMessage: 'Uploaden mislukt.',
    audit: { action: 'webshop.media.uploaded' },
    handler: async (formData, ctx) => {
        const file = formData.get('file') as File | null;
        if (!file || file.size === 0) {
            return { success: false, error: 'Geen bestand geselecteerd.' };
        }

        const uploadResult = await uploadToDirectus(file);
        if (!uploadResult.success) {
            return { success: false, error: uploadResult.error };
        }

        if (!uploadResult.id) {
            return { success: false, error: 'Uploaden mislukt.' };
        }

        ctx.setAudit({
            resource: { type: 'webshop_media', id: uploadResult.id, label: file.name || uploadResult.id },
            after: {
                asset_id: uploadResult.id,
                file_name: file.name,
                file_type: file.type,
                file_size: file.size,
            },
        });

        return { success: true, assetId: uploadResult.id, assetType: file.type };
    },
});

export async function uploadWebshopMedia(formData: FormData): Promise<UploadWebshopMediaResult> {
    return executeUploadWebshopMedia(formData);
}

// --- Drop windows ---

const executeSaveDropWindow = withBeheerAction<FormData, FormData, SaveDropWindowResult>({
    actionName: 'beheer-webshop-products.saveDropWindow',
    feature: 'webshop',
    fallbackErrorMessage: 'Opslaan mislukt.',
    audit: {
        action: (formData) => (formData.get('id') ? 'webshop.drop_window.updated' : 'webshop.drop_window.created'),
    },
    handler: async (formData, ctx) => {
        const idRaw = formData.get('id');
        const rawData = {
            name: formData.get('name'),
            status: formData.get('status'),
            opens_at: formData.get('opens_at') || null,
            closes_at: formData.get('closes_at'),
        };

        const validated = webshopDropWindowBeheerSchema.safeParse(rawData);
        if (!validated.success) {
            return {
                success: false,
                error: 'Vul alle verplichte velden correct in.',
                fieldErrors: z.flattenError(validated.error).fieldErrors,
            };
        }

        const { id: _omit, ...data } = validated.data;

        if (idRaw) {
            const id = Number(idRaw);
            const existing = await fetchDropWindowByIdDb(id);
            const ok = await updateDropWindowDb(id, data);
            if (!ok) throw new Error('Update failed');
            ctx.setAudit({
                action: 'webshop.drop_window.updated',
                resource: { type: 'webshop_drop_window', id: String(id), label: data.name },
                before: existing
                    ? {
                        name: existing.name,
                        status: existing.status,
                        opens_at: existing.opens_at,
                        closes_at: existing.closes_at,
                    }
                    : undefined,
                after: {
                    name: data.name,
                    status: data.status,
                    opens_at: data.opens_at,
                    closes_at: data.closes_at,
                },
            });
        } else {
            const id = await createDropWindowDb(data);
            if (!id) throw new Error('Insert failed');
            ctx.setAudit({
                action: 'webshop.drop_window.created',
                resource: { type: 'webshop_drop_window', id: String(id), label: data.name },
                after: {
                    name: data.name,
                    status: data.status,
                    opens_at: data.opens_at,
                    closes_at: data.closes_at,
                },
            });
        }

        revalidateWebshop();
        return { success: true };
    },
});

export async function saveDropWindow(formData: FormData): Promise<SaveDropWindowResult> {
    return executeSaveDropWindow(formData);
}

const executeDeleteDropWindow = withBeheerAction<number, number, SimpleWebshopResult>({
    actionName: 'beheer-webshop-products.deleteDropWindow',
    feature: 'webshop',
    fallbackErrorMessage: 'Verwijderen mislukt (mogelijk nog gekoppelde producten).',
    audit: { action: 'webshop.drop_window.deleted' },
    handler: async (id, ctx) => {
        const existing = await fetchDropWindowByIdDb(id);
        await deleteDropWindowDb(id);
        ctx.setAudit({
            resource: {
                type: 'webshop_drop_window',
                id: String(id),
                label: existing?.name ?? `Drop-window #${id}`,
            },
            before: existing
                ? {
                    name: existing.name,
                    status: existing.status,
                    opens_at: existing.opens_at,
                    closes_at: existing.closes_at,
                }
                : undefined,
        });
        revalidateWebshop();
        return { success: true };
    },
});

export async function deleteDropWindow(id: number): Promise<SimpleWebshopResult> {
    return executeDeleteDropWindow(id);
}

// --- Products (+ variants + media replace-on-save) ---

interface VariantInput {
    size?: string | null;
    color?: string | null;
    sku?: string | null;
    is_active?: boolean;
    stock_quantity?: number | string | null;
}

const variantKey = (v: { size?: string | null; color?: string | null }): string => `${v.size ?? ''}|${v.color ?? ''}`;

interface MediaInput {
    asset: string;
    display_order?: number;
}

const executeSaveProduct = withBeheerAction<FormData, FormData, SaveProductResult>({
    actionName: 'beheer-webshop-products.saveProduct',
    feature: 'webshop',
    fallbackErrorMessage: 'Opslaan mislukt.',
    audit: {
        action: (formData) => (formData.get('id') ? 'webshop.product.updated' : 'webshop.product.created'),
    },
    handler: async (formData, ctx) => {
        const idRaw = formData.get('id');
        const dropWindowIdRaw = formData.get('drop_window_id');
        const variantsRaw = formData.get('variants_json');
        const mediaRaw = formData.get('media_json');
        const customFieldsRaw = formData.get('custom_fields_json');

        let customFields: unknown = null;
        try {
            customFields = customFieldsRaw ? JSON.parse(String(customFieldsRaw)) : null;
        } catch {
            return { success: false, error: 'Ongeldige extra velden.' };
        }

        const rawData = {
            drop_window_id: dropWindowIdRaw ? Number(dropWindowIdRaw) : null,
            type: formData.get('type'),
            name: formData.get('name'),
            slug: formData.get('slug'),
            description: formData.get('description') || null,
            price: formData.get('price'),
            deposit_amount: formData.get('price'),
            max_orders: formData.get('max_orders') || null,
            stock_quantity: formData.get('stock_quantity') || null,
            is_active: formData.get('is_active') === 'on' || formData.get('is_active') === 'true',
            display_order: formData.get('display_order') ? Number(formData.get('display_order')) : 0,
            custom_fields: Array.isArray(customFields) && customFields.length > 0 ? customFields : null,
        };

        const validated = webshopProductBeheerSchema.safeParse(rawData);
        if (!validated.success) {
            return {
                success: false,
                error: 'Vul alle verplichte velden correct in.',
                fieldErrors: z.flattenError(validated.error).fieldErrors,
            };
        }

        let variants: VariantInput[] = [];
        let media: MediaInput[] = [];
        try {
            variants = variantsRaw ? (JSON.parse(String(variantsRaw)) as VariantInput[]) : [];
            media = mediaRaw ? (JSON.parse(String(mediaRaw)) as MediaInput[]) : [];
        } catch {
            return { success: false, error: 'Ongeldige varianten- of mediagegevens.' };
        }

        if (validated.data.type === 'clothing' && variants.length === 0) {
            return { success: false, error: 'Kledingproducten hebben minimaal 1 maat/variant nodig.' };
        }

        const variantData: Omit<WebshopProductVariantBeheer, 'id' | 'product_id'>[] = [];
        for (const [index, variant] of variants.entries()) {
            const parsed = webshopProductVariantBeheerSchema.safeParse({ ...variant, product_id: 0, display_order: index });
            if (!parsed.success) {
                const issue = parsed.error.issues.at(0);
                safeConsoleError('[beheer-webshop-products.actions.ts][saveProduct] variant validation failed', {
                    variant,
                    issues: parsed.error.issues,
                });
                return {
                    success: false,
                    error: `Ongeldige gegevens voor maat ${[variant.size, variant.color].filter(Boolean).join(' / ') || 'variant'} (${issue?.path.join('.') || 'onbekend veld'}: ${issue?.message ?? 'ongeldig'}).`,
                };
            }
            const { id: _vid, product_id: _pid, ...rest } = parsed.data;
            variantData.push({ ...rest, stock_quantity: rest.stock_quantity ?? null });
        }

        const { id: _omit, ...data } = validated.data;
        const hasSizes = data.type === 'clothing' && variantData.length > 0;
        const stockQuantity = hasSizes
            ? variantData.some((v) => v.stock_quantity === null)
                ? null
                : variantData.reduce((total, v) => total + (v.stock_quantity ?? 0), 0)
            : data.stock_quantity;
        const dbData = {
            ...data,
            stock_quantity: stockQuantity,
            max_orders: hasSizes ? null : data.max_orders,
            price: data.price.toFixed(2),
            deposit_amount: data.price.toFixed(2),
        };

        const auditSnapshot = {
            name: dbData.name,
            slug: dbData.slug,
            type: dbData.type,
            price: dbData.price,
            stock_quantity: dbData.stock_quantity,
            max_orders: dbData.max_orders,
            is_active: dbData.is_active,
            drop_window_id: dbData.drop_window_id,
        };

        let productId: number;
        if (idRaw) {
            productId = Number(idRaw);
            const existing = await fetchProductByIdDb(productId);
            const ok = await updateProductDb(productId, dbData);
            if (!ok) throw new Error('Update failed');

            const existingMedia = await fetchProductMediaDb(productId);
            await Promise.all(existingMedia.map((m) => deleteProductMediaDb(m.id)));

            ctx.setAudit({
                action: 'webshop.product.updated',
                resource: { type: 'webshop_product', id: String(productId), label: dbData.name },
                before: existing
                    ? {
                        name: existing.name,
                        slug: existing.slug,
                        type: existing.type,
                        price: existing.price,
                        stock_quantity: existing.stock_quantity,
                        max_orders: existing.max_orders,
                        is_active: existing.is_active,
                        drop_window_id: existing.drop_window_id,
                    }
                    : undefined,
                after: auditSnapshot,
            });
        } else {
            const newId = await createProductDb(dbData);
            if (!newId) throw new Error('Insert failed');
            productId = newId;
            ctx.setAudit({
                action: 'webshop.product.created',
                resource: { type: 'webshop_product', id: String(productId), label: dbData.name },
                after: auditSnapshot,
            });
        }

        const existingByKey = new Map(
            (idRaw ? await fetchProductVariantsDb(productId) : []).map((v) => [variantKey(v), v])
        );
        for (const variant of variantData) {
            const existing = existingByKey.get(variantKey(variant));
            if (existing) {
                existingByKey.delete(variantKey(variant));
                await updateProductVariantDb(existing.id, variant);
            } else {
                await createProductVariantDb({ ...variant, product_id: productId });
            }
        }
        await Promise.all([...existingByKey.values()].map((v) => deleteProductVariantDb(v.id)));

        for (const [index, item] of media.entries()) {
            if (!item.asset) continue;
            await createProductMediaDb({ product_id: productId, asset: item.asset, display_order: index });
        }

        revalidateWebshop();
        return { success: true, id: productId };
    },
});

export async function saveProduct(formData: FormData): Promise<SaveProductResult> {
    return executeSaveProduct(formData);
}

const executeDeleteProduct = withBeheerAction<number, number, SimpleWebshopResult>({
    actionName: 'beheer-webshop-products.deleteProduct',
    feature: 'webshop',
    fallbackErrorMessage: 'Verwijderen mislukt (mogelijk nog gekoppeld aan bestellingen).',
    audit: { action: 'webshop.product.deleted' },
    handler: async (id, ctx) => {
        const existing = await fetchProductByIdDb(id);
        await deleteProductDb(id);
        ctx.setAudit({
            resource: {
                type: 'webshop_product',
                id: String(id),
                label: existing?.name ?? `Product #${id}`,
            },
            before: existing
                ? {
                    name: existing.name,
                    slug: existing.slug,
                    type: existing.type,
                    price: existing.price,
                    is_active: existing.is_active,
                }
                : undefined,
        });
        revalidateWebshop();
        return { success: true };
    },
});

export async function deleteProduct(id: number): Promise<SimpleWebshopResult> {
    return executeDeleteProduct(id);
}

const executeToggleProductActive = withBeheerAction<
    { id: number; currentActive: boolean },
    { id: number; currentActive: boolean },
    SimpleWebshopResult
>({
    actionName: 'beheer-webshop-products.toggleProductActive',
    feature: 'webshop',
    fallbackErrorMessage: 'Bijwerken mislukt.',
    audit: { action: 'webshop.product.toggled' },
    handler: async ({ id, currentActive }, ctx) => {
        const existing = await fetchProductByIdDb(id);
        const nextActive = !currentActive;
        await updateProductDb(id, { is_active: nextActive });
        ctx.setAudit({
            resource: {
                type: 'webshop_product',
                id: String(id),
                label: existing?.name ?? `Product #${id}`,
            },
            before: { is_active: existing?.is_active ?? currentActive },
            after: { is_active: nextActive },
        });
        revalidateWebshop();
        return { success: true };
    },
});

export async function toggleProductActive(id: number, currentActive: boolean): Promise<SimpleWebshopResult> {
    return executeToggleProductActive({ id, currentActive });
}
