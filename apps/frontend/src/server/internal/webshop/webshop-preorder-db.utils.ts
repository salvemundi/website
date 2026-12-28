import 'server-only';
import { db, schema } from '@salvemundi/db';
import { completedWebshopPreorderWhere } from '@salvemundi/db/payment-visibility';
import { eq, desc, inArray } from 'drizzle-orm';
import { safeConsoleError } from '@/shared/lib/logger';

type PreorderRow = typeof schema.webshop_preorders.$inferSelect;
type PreorderLineRow = typeof schema.webshop_preorder_lines.$inferSelect;

export interface PreorderWithLines extends PreorderRow {
    lines: PreorderLineRow[];
}

const LINE_COLUMNS_WITHOUT_CUSTOM_FIELDS = {
    id: schema.webshop_preorder_lines.id,
    preorder_id: schema.webshop_preorder_lines.preorder_id,
    product_id: schema.webshop_preorder_lines.product_id,
    variant_id: schema.webshop_preorder_lines.variant_id,
    quantity: schema.webshop_preorder_lines.quantity,
    unit_price: schema.webshop_preorder_lines.unit_price,
    product_name_snapshot: schema.webshop_preorder_lines.product_name_snapshot,
    variant_label_snapshot: schema.webshop_preorder_lines.variant_label_snapshot,
};

// Fetches the lines of the given preorders. `custom_field_values` was added later; when that
// column does not exist in the database yet, `select *` throws and takes every order page down
// with it. Fall back to the columns that always exist so orders stay readable (custom field answers are then empty).
async function fetchLinesForPreordersDb(preorderIds: number[]): Promise<PreorderLineRow[]> {
    if (preorderIds.length === 0) return [];
    const where = inArray(schema.webshop_preorder_lines.preorder_id, preorderIds);
    try {
        return await db.select().from(schema.webshop_preorder_lines).where(where);
    } catch (error) {
        safeConsoleError('[webshop-preorder-db.utils.ts][fetchLinesForPreordersDb] custom_field_values niet beschikbaar, fallback zonder die kolom', error);
        const rows = await db.select(LINE_COLUMNS_WITHOUT_CUSTOM_FIELDS).from(schema.webshop_preorder_lines).where(where);
        return rows.map(row => ({ ...row, custom_field_values: null }));
    }
}

export async function fetchPreorderByIdDb(id: number): Promise<PreorderRow | null> {
    const rows = await db.select().from(schema.webshop_preorders).where(eq(schema.webshop_preorders.id, id)).limit(1);
    return rows[0] ?? null;
}

export async function fetchPreorderWithLinesDb(id: number): Promise<PreorderWithLines | null> {
    const preorder = await fetchPreorderByIdDb(id);
    if (!preorder) return null;

    const lines = await fetchLinesForPreordersDb([id]);
    return { ...preorder, lines };
}

export async function fetchCompletedPreordersDb(): Promise<PreorderWithLines[]> {
    const preorders = await db
        .select()
        .from(schema.webshop_preorders)
        .where(completedWebshopPreorderWhere())
        .orderBy(desc(schema.webshop_preorders.created_at));
    if (preorders.length === 0) return [];

    const lines = await fetchLinesForPreordersDb(preorders.map(p => p.id));
    return preorders.map(p => ({ ...p, lines: lines.filter(l => l.preorder_id === p.id) }));
}

export async function updatePreorderDb(id: number, data: Partial<PreorderRow>): Promise<boolean> {
    if (Object.keys(data).length === 0) return true;
    const result = await db.update(schema.webshop_preorders).set(data as NonNullable<unknown>).where(eq(schema.webshop_preorders.id, id));
    return result.count > 0;
}
