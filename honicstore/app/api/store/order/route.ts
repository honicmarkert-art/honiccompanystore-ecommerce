import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { getSupabaseClient } from '@/lib/supabase-server'
import { enhancedRateLimit } from '@/lib/enhanced-rate-limit'
import { shelfQuery, storeCategoryIds, storeCode, toStoreProduct } from '@/lib/store-order'

export const dynamic = 'force-dynamic'

const Body = z.object({
  id: z.string().uuid(), // made by the phone: sending the same order again never makes two
  name: z.string().trim().max(60).optional().default(''),
  items: z.array(z.object({ productId: z.number().int().positive(), optionId: z.number().int().positive().nullable().optional(), quantity: z.number().int().min(1).max(50) })).max(30),
  /** asked for but not on the website: the counter prices or removes them */
  requests: z.array(z.object({ text: z.string().trim().min(1).max(120), quantity: z.number().int().min(1).max(50) })).max(20).optional().default([]),
}).refine((b) => b.items.length + b.requests.length > 0)

const fail = (error: string, status = 400) => NextResponse.json({ error }, { status, headers: { 'Cache-Control': 'no-store' } })

/** POST /api/store/order -> send an in-store order to the counter. Prices and stock are checked here. */
export async function POST(request: NextRequest) {
  const limit = await enhancedRateLimit(request)
  if (!limit.allowed) return fail('Too many tries. Wait a minute and try again.', 429)
  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return fail('Something in the order is not right. Refresh the page and try again.')
  const b = parsed.data
  const db = getSupabaseClient()

  const ids = [...new Set(b.items.map((i) => i.productId))]
  const { data, error } = ids.length ? await shelfQuery(db, await storeCategoryIds(db)).in('id', ids) : { data: [], error: null }
  if (error) return fail('Could not check the products. Try again.', 500)
  const products = new Map((data || []).map((p) => { const s = toStoreProduct(p as never); return [s.id, s] }))

  // one line per product and option; prices and stock from the database
  const merged = new Map<string, { product_id: number; variant_id: number | null; quantity: number; price: number }>()
  for (const i of b.items) {
    const p = products.get(i.productId)
    if (!p) return fail('A product in your order is not sold in the shop any more. Remove it and try again.')
    const o = i.optionId ? p.options.find((x) => x.id === i.optionId) : null
    if (p.options.length && !o) return fail(`Choose an option for ${p.name}.`)
    if (!p.options.length && i.optionId) return fail(`${p.name} has no options. Remove it and add it again.`)
    const key = `${p.id}-${o?.id ?? 0}`
    const line = merged.get(key) || { product_id: p.id, variant_id: o?.id ?? null, quantity: 0, price: o ? o.price : p.price }
    line.quantity += i.quantity
    const have = o ? o.stock : p.stock
    if (line.quantity > have) return fail(have > 0 ? `Only ${have} of ${p.name}${o ? ` (${o.name})` : ''} left.` : `${p.name}${o ? ` (${o.name})` : ''} is out of stock.`)
    if (line.price <= 0) return fail(`${p.name} has no price yet. Ask at the counter.`)
    merged.set(key, line)
  }

  const requests = b.requests.map((q) => ({ text: q.text.replace(/\s+/g, ' '), quantity: q.quantity }))
  const { data: r, error: rpcError } = await db.rpc('store_order', { p_order: b.id, p_items: [...merged.values()], p_name: b.name, p_requests: requests })
  if (rpcError) {
    if (rpcError.code === 'P0001') return fail(rpcError.message)
    console.error('[store order]', rpcError.message)
    return fail('Could not send the order. Try again.', 500)
  }
  const o = r as { no: number; reference: string; total: number }
  return NextResponse.json({ code: storeCode(o.no), reference: o.reference, total: Math.round(Number(o.total)) }, { headers: { 'Cache-Control': 'no-store' } })
}

type Status = 'waiting' | 'paid' | 'done' | 'removed'

/** GET /api/store/order?ref= -> the order's number, items and where it is (waiting, paid by phone, done). */
export async function GET(request: NextRequest) {
  const ref = (request.nextUrl.searchParams.get('ref') || '').trim()
  if (!/^[0-9a-f]{32}$/i.test(ref)) return fail('Order not found', 404)
  const db = getSupabaseClient()
  const { data: o } = await db.from('orders').select('id, total_amount, payment_status, payment_method, status, order_items(product_name, variant_name, quantity, price)').eq('reference_id', ref).maybeSingle()
  if (!o) return fail('Order not found', 404)
  const { data: s } = await db.from('store_orders').select('no, name, day, handed_at, removed_at, requests').eq('order_id', o.id).maybeSingle()
  if (!s) return fail('Order not found', 404)
  const paid = o.payment_status === 'paid'
  const status: Status = s.removed_at && !paid ? 'removed'
    : paid && (s.handed_at || String(o.payment_method || '').startsWith('shop_')) ? 'done' // handed over, or paid at the counter (and handed over there)
      : paid ? 'paid' : 'waiting'
  const today = new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10)
  return NextResponse.json({
    code: storeCode(s.no), name: s.name, total: Math.round(Number(o.total_amount)), status, today: s.day === today,
    items: (o.order_items || []).map((i) => ({ name: i.product_name, option: i.variant_name, quantity: i.quantity, price: Math.round(Number(i.price)) })),
    // until the counter sells it, items asked for that the counter must price
    requests: paid ? [] : ((s.requests || []) as { text: string; quantity: number }[]),
  }, { headers: { 'Cache-Control': 'no-store' } })
}
