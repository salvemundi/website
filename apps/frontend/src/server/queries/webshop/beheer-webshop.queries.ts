import 'server-only';
import { requireBeheerFeature } from '@/server/auth/auth-utils';
import { fetchAllDropWindowsDb, fetchAllProductsDb, fetchProductVariantsDb, fetchProductMediaDb, fetchProductSalesDb } from '@/server/internal/webshop/webshop-product-db.utils';
import { fetchCompletedPreordersDb } from '@/server/internal/webshop/webshop-preorder-db.utils';

export async function getBeheerDropWindows() {
    await requireBeheerFeature('webshop');
    return fetchAllDropWindowsDb();
}

export async function getBeheerProducts() {
    await requireBeheerFeature('webshop');
    return fetchAllProductsDb();
}

export async function getBeheerProductSales() {
    await requireBeheerFeature('webshop');
    return fetchProductSalesDb();
}

export async function getBeheerProductVariants(productId: number) {
    await requireBeheerFeature('webshop');
    return fetchProductVariantsDb(productId);
}

export async function getBeheerProductMedia(productId: number) {
    await requireBeheerFeature('webshop');
    return fetchProductMediaDb(productId);
}

export async function getBeheerPreorders() {
    await requireBeheerFeature('webshop');
    return fetchCompletedPreordersDb();
}

export async function getBeheerPickupList() {
    await requireBeheerFeature('webshop_pickup');
    return fetchCompletedPreordersDb();
}
