/**
 * Product specifications as shoppers may see them. Importers store their bookkeeping in the same field
 * (supplier links, Taobao / AliExpress ids, the yuan price we pay, search words): that must never reach
 * the browser, because buying prices are private to the admin. Values are always text.
 */
const INTERNAL = /^(taobao|aliexpress|1688|source$|search_query$|reference_price|honic_price|price_cny|cny|cost|buying|supplier_url|listing$|language$|import_|_)/i

export const isInternalSpec = (key: string) => INTERNAL.test(key.trim())

export function publicSpecs(specs: unknown): Record<string, string> {
  let o = specs
  if (typeof o === 'string') { try { o = JSON.parse(o) } catch { return {} } }
  if (!o || typeof o !== 'object' || Array.isArray(o)) return {}
  return Object.fromEntries(
    Object.entries(o as Record<string, unknown>)
      .filter(([k, v]) => !isInternalSpec(k) && v != null && typeof v !== 'object' && String(v).trim() !== '')
      .map(([k, v]) => [k, String(v)]),
  )
}

/** SKU codes made by importers carry the supplier and its item number (ALIEXPRESS-1005…, SHOP-AE-…, TAOBAO-…): never sent to shoppers. */
export const publicSku = (sku: unknown): string | null => {
  const s = typeof sku === 'string' ? sku.trim() : ''
  if (!s || /^(SHOP-AE|ALIEXPRESS|AE-|TAOBAO|TB-|1688)/i.test(s) || /\d{10,}/.test(s)) return null
  return s
}
