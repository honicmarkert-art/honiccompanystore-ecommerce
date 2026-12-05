/**
 * In-store orders: customers inside the shop scan the QR code, pick Honic's own shelf products on their
 * phone and send the order to the counter (database/2026-12-06-store-orders.sql). Server only.
 */
import type { SupabaseClient } from '@supabase/supabase-js'

/** Honic's own seller accounts; products without a seller are Honic's too. */
export const honicSellerIds = () => (process.env.HONIC_OWN_SELLER_IDS || '').split(',').map((s) => s.trim()).filter((s) => /^[0-9a-f-]{36}$/i.test(s))

export type StoreProduct = {
  id: number; name: string; image: string | null; price: number; stock: number
  options: { id: number; name: string; price: number; stock: number }[]
}

type Row = {
  id: number; name: string; image: string | null; price: number | string; stock_quantity: number | null; supplier_id: string | null
  product_variants: { id: number; variant_name: string | null; price: number | string | null; stock_quantity: number | null }[] | null
}

/** Shelf products: Honic's own, shown on the website, not ordered from China. */
export function shelfQuery(db: SupabaseClient) {
  const own = honicSellerIds()
  const q = db.from('products').select('id, name, image, price, stock_quantity, supplier_id, product_variants(id, variant_name, price, stock_quantity)')
    .not('is_hidden', 'is', true).not('import_china', 'is', true)
  return own.length ? q.or(`supplier_id.is.null,supplier_id.in.(${own.join(',')})`) : q.is('supplier_id', null)
}

export const toStoreProduct = (p: Row): StoreProduct => ({
  id: Number(p.id), name: p.name, image: typeof p.image === 'string' && p.image.startsWith('https://') ? p.image : null,
  price: Math.round(Number(p.price) || 0), stock: Math.max(0, Number(p.stock_quantity) || 0),
  options: (p.product_variants || []).map((v) => ({ id: Number(v.id), name: v.variant_name || `Option ${v.id}`, price: Math.round(Number(v.price ?? p.price) || 0), stock: Math.max(0, Number(v.stock_quantity) || 0) })),
})

export const storeCode = (no: number) => `C-${no}`
