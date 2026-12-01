import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { computePromotion } from '@/lib/promotion-calc'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

/**
 * POST /api/promotions/validate { code, cartItems: [{ productId, price, quantity }], subtotal }
 * Cart preview of a coupon. Same rules as the order (lib/promotion-calc.ts), which re-checks everything
 * with database prices when the order is placed. Free shipping is applied at checkout, where the
 * delivery charge is known: the answer says freeShipping: true.
 */
export async function POST(request: NextRequest) {
  try {
    const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!)
    const body = await request.json().catch(() => ({}))
    const { code, cartItems, subtotal } = body || {}
    if (!code || !Array.isArray(cartItems) || subtotal === undefined) return NextResponse.json({ success: false, error: 'Missing required fields' }, { status: 400 })

    const now = new Date().toISOString()
    const { data: promotion } = await db.from('supplier_promotions').select('*')
      .eq('code', String(code).toUpperCase().trim()).eq('is_active', true).gte('end_date', now).lte('start_date', now).maybeSingle()
    if (!promotion) return NextResponse.json({ success: false, error: 'Invalid or expired promotion code' }, { status: 404 })
    if (promotion.usage_limit && promotion.used_count >= promotion.usage_limit) return NextResponse.json({ success: false, error: 'Promotion code has reached its usage limit' }, { status: 400 })

    const items = cartItems
      .map((i: { productId?: number; product_id?: number; price?: number; quantity?: number }) => ({ product_id: Number(i.productId || i.product_id), total_price: (Number(i.price) || 0) * (Number(i.quantity) || 1) }))
      .filter((i: { product_id: number }) => i.product_id > 0)
      .slice(0, 200)
    if (!items.length) return NextResponse.json({ success: false, error: 'Cart is empty' }, { status: 400 })
    const { data: products } = await db.from('products').select('id, supplier_id, user_id').in('id', items.map((i: { product_id: number }) => i.product_id))

    const r = computePromotion(promotion, products || [], items, 0) // delivery is added at checkout
    if (!r.ok) return NextResponse.json({ success: false, error: r.error, ...(r.minPurchase ? { minPurchase: r.minPurchase } : {}) }, { status: 400 })

    return NextResponse.json({
      success: true,
      promotion: {
        id: promotion.id, code: promotion.code, name: promotion.name,
        discountType: promotion.discount_type, discountValue: promotion.discount_value,
        discountAmount: r.itemsDiscount, freeShipping: r.freeShipping,
        finalTotal: Number(subtotal) - r.itemsDiscount,
        supplierSubtotal: r.eligibleSubtotal, supplierFinalTotal: r.eligibleSubtotal - r.itemsDiscount,
      },
    })
  } catch {
    return NextResponse.json({ success: false, error: 'An unexpected error occurred' }, { status: 500 })
  }
}
