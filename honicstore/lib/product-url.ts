/**
 * The one address of a product page. Links, the canonical tag and the sitemap all use it,
 * so Google sees a single URL per product. The page only reads the number in front
 * (/products/12-anything opens product 12); the words after it are for people and search.
 */
const words = (s: string) =>
  s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80).replace(/-+$/, '')

export const productPath = (p: { id: number | string; name?: string | null; slug?: string | null; importChina?: boolean | null }) => {
  if (p.importChina) return `/buy-from-china/${p.id}`
  const w = words(p.name || p.slug || '') // the name: the product page knows it, so links and canonical match
  return `/products/${p.id}${w ? `-${w}` : ''}`
}
