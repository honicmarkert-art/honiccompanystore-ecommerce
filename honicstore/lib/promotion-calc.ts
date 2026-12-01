/**
 * One coupon calculation for both the cart preview (/api/promotions/validate) and the order
 * (/api/orders), so what the shopper sees is exactly what is charged.
 *  - A coupon belongs to a seller (supplier_id). Honic's own coupons cover every Honic product,
 *    including old ones without a seller (HONIC_OWN_SELLER_IDS lists the Honic store accounts).
 *  - "Selected products" coupons count only those products.
 *  - free_shipping removes the local delivery charge (not China freight), with or without a discount.
 * Prices always come from the database, never from the browser.
 */
export type PromotionRow = {
  supplier_id: string | null
  applies_to_all_products: boolean | null
  product_ids: (string | number)[] | null
  discount_type: string
  discount_value: number | string
  max_discount_amount: number | string | null
  min_purchase_amount: number | string | null
  free_shipping?: boolean | null
}
export type PromoProduct = { id: number; supplier_id: string | null; user_id: string | null }
export type PromoItem = { product_id: number; total_price: number }
export type PromotionResult =
  | { ok: true; discount: number; itemsDiscount: number; freeShipping: boolean; eligibleSubtotal: number }
  | { ok: false; error: string; minPurchase?: number }

const honicIds = () => (process.env.HONIC_OWN_SELLER_IDS || '').split(',').map((s) => s.trim()).filter(Boolean)

export function computePromotion(p: PromotionRow, products: PromoProduct[], items: PromoItem[], shippingFee: number): PromotionResult {
  const honic = honicIds()
  const promoIsHonic = !!p.supplier_id && honic.includes(p.supplier_id)
  const belongs = (prod: PromoProduct) =>
    (!!p.supplier_id && (prod.supplier_id === p.supplier_id || prod.user_id === p.supplier_id)) ||
    (promoIsHonic && (!prod.supplier_id || honic.includes(prod.supplier_id)))
  const only = !p.applies_to_all_products && Array.isArray(p.product_ids) && p.product_ids.length > 0 ? new Set(p.product_ids.map(String)) : null
  const byId = new Map(products.map((x) => [Number(x.id), x]))
  const eligible = items.filter((it) => { const prod = byId.get(Number(it.product_id)); return !!prod && belongs(prod) && (!only || only.has(String(it.product_id))) })
  if (!eligible.length) return { ok: false, error: only ? 'This code is only for selected products, and none are in your cart.' : 'This code does not apply to the items in your cart.' }

  const eligibleSubtotal = eligible.reduce((n, it) => n + (Number(it.total_price) || 0), 0)
  const min = Number(p.min_purchase_amount) || 0
  if (min > 0 && eligibleSubtotal < min) return { ok: false, error: `Spend at least TSh ${Math.round(min).toLocaleString('en-US')} on the qualifying items to use this code.`, minPurchase: min }

  const value = Number(p.discount_value) || 0
  let itemsDiscount = 0
  if (value > 0) {
    if (p.discount_type === 'percentage') {
      itemsDiscount = (eligibleSubtotal * value) / 100
      const cap = Number(p.max_discount_amount) || 0
      if (cap > 0) itemsDiscount = Math.min(itemsDiscount, cap)
    } else itemsDiscount = value
  }
  itemsDiscount = Math.round(Math.min(itemsDiscount, eligibleSubtotal)) // whole shillings
  const freeShipping = !!p.free_shipping
  const discount = itemsDiscount + (freeShipping ? Math.max(0, Math.round(shippingFee || 0)) : 0)
  return { ok: true, discount, itemsDiscount, freeShipping, eligibleSubtotal }
}
