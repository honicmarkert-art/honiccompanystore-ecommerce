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

/** The in-shop order page sells DIY electronic components only: this department and all its subcategories. */
export const STORE_DEPARTMENT = 'diy-electronic-components'

let tree: { at: number; ids: string[] } | null = null
/** Ids of STORE_DEPARTMENT and every category under it (cached 10 minutes). */
export async function storeCategoryIds(db: SupabaseClient): Promise<string[]> {
  if (tree && Date.now() - tree.at < 10 * 60_000) return tree.ids
  const { data, error } = await db.from('categories').select('id, slug, parent_id')
  if (error || !data) throw new Error('categories')
  const root = data.find((c) => c.slug === STORE_DEPARTMENT)
  const ids = new Set<string>(root ? [String(root.id)] : [])
  for (let grew = true; grew;) {
    grew = false
    for (const c of data) if (c.parent_id && ids.has(String(c.parent_id)) && !ids.has(String(c.id))) { ids.add(String(c.id)); grew = true }
  }
  tree = { at: Date.now(), ids: [...ids] }
  return tree.ids
}

/** Shelf products for the in-shop page: Honic's own DIY components (cats = storeCategoryIds), shown on the website, not ordered from China. */
export function shelfQuery(db: SupabaseClient, cats: string[]) {
  const own = honicSellerIds()
  const q = db.from('products').select('id, name, image, price, stock_quantity, supplier_id, product_variants(id, variant_name, price, stock_quantity)')
    .not('is_hidden', 'is', true).not('import_china', 'is', true).in('category_id', cats.length ? cats : ['00000000-0000-0000-0000-000000000000'])
  return own.length ? q.or(`supplier_id.is.null,supplier_id.in.(${own.join(',')})`) : q.is('supplier_id', null)
}

export const toStoreProduct = (p: Row): StoreProduct => ({
  id: Number(p.id), name: p.name, image: typeof p.image === 'string' && p.image.startsWith('https://') ? p.image : null,
  price: Math.round(Number(p.price) || 0), stock: Math.max(0, Number(p.stock_quantity) || 0),
  options: (p.product_variants || []).map((v) => ({ id: Number(v.id), name: v.variant_name || `Option ${v.id}`, price: Math.round(Number(v.price ?? p.price) || 0), stock: Math.max(0, Number(v.stock_quantity) || 0) })),
})

export const storeCode = (no: number) => `C-${no}`
