import { NextRequest, NextResponse } from 'next/server'
import { getSupabaseClient } from '@/lib/supabase-server'
import { shelfQuery, storeCategoryIds, toStoreProduct } from '@/lib/store-order'

export const dynamic = 'force-dynamic'

/** GET /api/store/products?q= -> products on the shop's shelves, for ordering inside the shop (in stock first). */
export async function GET(request: NextRequest) {
  const q = (request.nextUrl.searchParams.get('q') || '').trim().slice(0, 60).replace(/[%,()"\\*]/g, ' ').trim()
  const db = getSupabaseClient()
  let query = shelfQuery(db, await storeCategoryIds(db))
  if (q) query = query.or(`name.ilike.%${q}%,sku.ilike.%${q}%,brand.ilike.%${q}%`)
  const { data, error } = await query.order('in_stock', { ascending: false }).order('sold_count', { ascending: false, nullsFirst: false }).limit(40)
  if (error) return NextResponse.json({ error: 'Could not load products' }, { status: 500 })
  return NextResponse.json({ products: (data || []).map((p) => toStoreProduct(p as never)) }, { headers: { 'Cache-Control': 'no-store' } })
}
