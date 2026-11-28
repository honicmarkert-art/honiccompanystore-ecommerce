/**
 * "New" badge rule: a product is new for NEW_PRODUCT_DAYS after it was added to the shop.
 * Follows the date only (the old manual is_new switch stayed on for months, so it is ignored).
 */
export const NEW_PRODUCT_DAYS = 14

export function isNewProduct(createdAt: string | null | undefined, now = Date.now()): boolean {
  if (!createdAt) return false
  const t = new Date(createdAt).getTime()
  return Number.isFinite(t) && t <= now && now - t < NEW_PRODUCT_DAYS * 86_400_000
}
