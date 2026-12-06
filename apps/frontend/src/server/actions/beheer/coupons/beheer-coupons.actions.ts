'use server';

import { revalidatePath } from 'next/cache';
import { db, schema } from '@salvemundi/db';
import { eq } from 'drizzle-orm';
import { type Coupon } from '@/components/islands/beheer/coupons/coupon-types';
import { withBeheerAction, type ActionFieldErrors } from '@/server/actions/action-wrapper';
import { z } from 'zod';

const couponFormSchema = z.object({
    coupon_code: z.string().min(1, 'Coupon code is verplicht').transform((val) => val.trim().toUpperCase()),
    discount_type: z.enum(['fixed', 'percentage']),
    discount_value: z.preprocess(
        (val) => (typeof val === 'string' ? parseFloat(val.replace(',', '.')) : val),
        z.number().positive('Ongeldige kortingswaarde: moet een positief getal zijn')
    ),
    usage_limit: z.preprocess(
        (val) => (val === '' || val === null || val === undefined ? null : Number(val)),
        z.number().min(1, 'Gebruikslimiet moet minimaal 1 zijn').nullable()
    ),
    valid_from: z.string().nullable().transform((val) => val || null),
    valid_until: z.string().nullable().transform((val) => val || null),
    is_active: z.preprocess((val) => val === 'on' || val === true, z.boolean()),
}).refine(
    (data) => !(data.discount_type === 'percentage' && data.discount_value > 100),
    {
        message: 'Percentage moet tussen 0.01% en 100% liggen',
        path: ['discount_value'],
    }
);

type CreateCouponResult = {
    success: boolean;
    data?: Coupon;
    error?: string;
    fieldErrors?: ActionFieldErrors;
};

type SimpleCouponResult = { success: boolean; error?: string };

const executeCreateCoupon = withBeheerAction({
    actionName: 'beheer-coupons.createCoupon',
    feature: 'coupons',
    schema: couponFormSchema,
    mapInput: (formData: FormData) => ({
        coupon_code: formData.get('coupon_code'),
        discount_type: formData.get('discount_type'),
        discount_value: formData.get('discount_value'),
        usage_limit: formData.get('usage_limit'),
        valid_from: formData.get('valid_from'),
        valid_until: formData.get('valid_until'),
        is_active: formData.get('is_active'),
    }),
    validationErrorMessage: 'Validatie mislukt',
    fallbackErrorMessage: 'Aanmaken mislukt (controleer op unieke code of velden)',
    audit: { action: 'finance.coupon.created' },
    handler: async (data, ctx): Promise<CreateCouponResult> => {
        const inserted = await db
            .insert(schema.coupons)
            .values({
                coupon_code: data.coupon_code,
                discount_type: data.discount_type,
                discount_value: data.discount_value,
                is_active: data.is_active,
                usage_count: 0,
                usage_limit: data.usage_limit,
                valid_from: data.valid_from,
                valid_until: data.valid_until,
            })
            .returning();

        if (inserted.length === 0) throw new Error('Insert returned no data');
        const item = inserted[0];

        ctx.setAudit({
            resource: { type: 'coupon', id: String(item.id), label: data.coupon_code },
            after: {
                coupon_code: data.coupon_code,
                discount_type: data.discount_type,
                discount_value: data.discount_value,
                usage_limit: data.usage_limit,
                valid_from: data.valid_from,
                valid_until: data.valid_until,
                is_active: data.is_active,
            },
        });

        revalidatePath('/beheer/coupons');

        const newCoupon: Coupon = {
            ...item,
            id: Number(item.id),
            coupon_code: item.coupon_code || '',
            discount_type: (item.discount_type || 'percentage') as 'fixed' | 'percentage',
            discount_value: Number(item.discount_value),
            usage_count: Number(item.usage_count),
            usage_limit: item.usage_limit ? Number(item.usage_limit) : null,
            valid_from: item.valid_from ? new Date(item.valid_from).toISOString() : null,
            valid_until: item.valid_until ? new Date(item.valid_until).toISOString() : null,
            is_active: !!item.is_active,
            date_created: item.date_created ? new Date(item.date_created).toISOString() : undefined,
        };

        return { success: true, data: newCoupon };
    },
});

export async function createCoupon(formData: FormData): Promise<CreateCouponResult> {
    return executeCreateCoupon(formData);
}

const executeDeleteCoupon = withBeheerAction<number, number, SimpleCouponResult>({
    actionName: 'beheer-coupons.deleteCoupon',
    feature: 'coupons',
    fallbackErrorMessage: 'Verwijderen mislukt (wordt mogelijk nog gebruikt)',
    audit: { action: 'finance.coupon.deleted' },
    handler: async (id, ctx) => {
        const existing = await db.query.coupons.findFirst({
            where: eq(schema.coupons.id, id),
            columns: { coupon_code: true, discount_type: true, discount_value: true, is_active: true },
        });

        await db.delete(schema.coupons).where(eq(schema.coupons.id, id));

        ctx.setAudit({
            resource: {
                type: 'coupon',
                id: String(id),
                label: existing?.coupon_code ?? `Coupon #${id}`,
            },
            before: existing
                ? {
                    coupon_code: existing.coupon_code,
                    discount_type: existing.discount_type,
                    discount_value: existing.discount_value,
                    is_active: existing.is_active,
                }
                : undefined,
        });

        revalidatePath('/beheer/coupons');
        return { success: true };
    },
});

export async function deleteCoupon(id: number): Promise<SimpleCouponResult> {
    return executeDeleteCoupon(id);
}

const executeToggleCouponActive = withBeheerAction<
    { id: number; currentActive: boolean },
    { id: number; currentActive: boolean },
    SimpleCouponResult
>({
    actionName: 'beheer-coupons.toggleCouponActive',
    feature: 'coupons',
    fallbackErrorMessage: 'Bijwerken mislukt',
    audit: { action: 'finance.coupon.toggled' },
    handler: async ({ id, currentActive }, ctx) => {
        const existing = await db.query.coupons.findFirst({
            where: eq(schema.coupons.id, id),
            columns: { coupon_code: true, is_active: true },
        });
        const nextActive = !currentActive;

        await db.update(schema.coupons).set({ is_active: nextActive }).where(eq(schema.coupons.id, id));

        ctx.setAudit({
            resource: {
                type: 'coupon',
                id: String(id),
                label: existing?.coupon_code ?? `Coupon #${id}`,
            },
            before: { is_active: existing?.is_active ?? currentActive },
            after: { is_active: nextActive },
        });

        revalidatePath('/beheer/coupons');
        return { success: true };
    },
});

export async function toggleCouponActive(id: number, currentActive: boolean): Promise<SimpleCouponResult> {
    return executeToggleCouponActive({ id, currentActive });
}
