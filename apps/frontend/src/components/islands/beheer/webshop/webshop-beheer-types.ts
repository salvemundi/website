import { webshopCustomFieldsSchema, webshopCustomFieldValuesSchema } from '@salvemundi/validations/schema/webshop.zod';

export interface BeheerDropWindow {
    id: number;
    name: string | null;
    status: string | null;
    opens_at: string | null;
    closes_at: string | null;
}

export interface BeheerVariant {
    id: number;
    product_id: number;
    size: string | null;
    color: string | null;
    sku: string | null;
    is_active: boolean | null;
    stock_quantity?: number | null;
}

export interface BeheerMedia {
    id: number;
    product_id: number;
    asset: string;
}

export interface BeheerProduct {
    id: number;
    drop_window_id: number | null;
    type: string | null;
    name: string | null;
    slug: string | null;
    description: string | null;
    price: string | null;
    max_orders?: number | null;
    stock_quantity?: number | null;
    custom_fields?: unknown;
    is_active: boolean | null;
    display_order: number | null;
    variants: BeheerVariant[];
    media: BeheerMedia[];
    sales?: BeheerProductSales;
}

// Units sold per product. `paid` = completed orders, `pending` = still awaiting payment.
export interface BeheerProductSales {
    paid: number;
    pending: number;
    byVariant: { label: string; paid: number; pending: number }[];
}

export interface BeheerPreorderLine {
    id: number;
    product_id?: number | null;
    quantity: number;
    unit_price: string | null;
    product_name_snapshot: string | null;
    variant_label_snapshot: string | null;
    custom_field_values?: unknown;
}

export interface BeheerPreorder {
    id: number;
    created_at: string | null;
    first_name: string | null;
    last_name: string | null;
    email: string | null;
    phone_number: string | null;
    status: string | null;
    subtotal_amount: string | null;
    deposit_paid: boolean | null;
    picked_up?: boolean | null;
    picked_up_at?: string | null;
    pickup_notes: string | null;
    lines: BeheerPreorderLine[];
}

// Board-only pickup checklist row — a subset of BeheerPreorder, only what's needed to check
// off which member has collected their item.
export interface BeheerPickupOrder {
    id: number;
    first_name: string | null;
    last_name: string | null;
    email: string | null;
    picked_up?: boolean | null;
    picked_up_at?: string | null;
    lines: BeheerPreorderLine[];
}

// jsonb columns come back as `unknown`; parse them defensively before rendering.
export function parseCustomFieldDefs(value: unknown): { label: string; max_length: number }[] {
    const parsed = webshopCustomFieldsSchema.safeParse(value);
    return parsed.success ? parsed.data : [];
}

export function formatCustomFieldValues(value: unknown): string {
    const parsed = webshopCustomFieldValuesSchema.safeParse(value);
    return parsed.success ? parsed.data.map(f => ` · ${f.label}: ${f.value}`).join('') : '';
}
