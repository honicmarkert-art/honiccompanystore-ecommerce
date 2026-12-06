import { MetadataRoute } from 'next'
import { getSupabaseClient } from '@/lib/supabase-server'
import { getCategoryTree } from '@/lib/home-data'
import { productPath } from '@/lib/product-url'

/**
 * Every public page Google should know, each at the same address as its canonical tag:
 * the main pages, the departments that have products, and every visible product
 * (items ordered from China at /buy-from-china/ID). Private pages are blocked in robots.ts.
 */
// cached for an hour (was rebuilt on every crawler visit)
export const revalidate = 3600

const PAGES: [string, MetadataRoute.Sitemap[number]['changeFrequency'], number][] = [
  ['', 'daily', 1],
  ['/products', 'daily', 0.9],
  ['/categories', 'daily', 0.9],
  ['/buy-from-china', 'daily', 0.8],
  ['/products?sort=popular', 'daily', 0.6],
  ['/products?sort=newest', 'daily', 0.6],
  ['/services/stem-kits', 'monthly', 0.6],
  ['/become-supplier', 'monthly', 0.6],
  ['/about', 'monthly', 0.6],
  ['/contact', 'monthly', 0.6],
  ['/support', 'monthly', 0.5],
  ['/support/help-center', 'monthly', 0.5],
  ['/support/shipping-info', 'monthly', 0.5],
  ['/support/returns-refunds', 'monthly', 0.5],
  ['/support/order-tracking', 'monthly', 0.4],
  ['/support/technical-support', 'monthly', 0.4],
  ['/terms', 'yearly', 0.3],
  ['/privacy', 'yearly', 0.3],
  ['/cookies', 'yearly', 0.3],
]

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = process.env.NEXT_PUBLIC_SITE_URL || process.env.NEXT_PUBLIC_APP_URL || process.env.NEXT_PUBLIC_WEBSITE_URL || 'https://www.honiccompanystore.com'
  const now = new Date()
  const out: MetadataRoute.Sitemap = PAGES.map(([path, changeFrequency, priority]) => ({ url: `${baseUrl}${path}`, lastModified: now, changeFrequency, priority }))

  // departments with products, at the address /products gives as canonical
  try {
    for (const main of await getCategoryTree()) {
      if (main.count > 0) out.push({ url: `${baseUrl}/products?mainCategory=${encodeURIComponent(main.slug)}`, changeFrequency: 'daily', priority: 0.7 })
      for (const sub of main.children) {
        if (sub.count > 0) out.push({ url: `${baseUrl}/products?mainCategory=${encodeURIComponent(main.slug)}&subCategory=${encodeURIComponent(sub.slug)}`, changeFrequency: 'daily', priority: 0.6 })
      }
    }
  } catch {
    // the sitemap still lists the pages and products
  }

  // every visible product, 1000 at a time
  try {
    const db = getSupabaseClient()
    for (let from = 0; ; from += 1000) {
      const { data, error } = await db
        .from('products')
        .select('id, name, slug, import_china, updated_at')
        .or('is_hidden.is.null,is_hidden.eq.false')
        .order('id')
        .range(from, from + 999)
      if (error || !data) break
      for (const p of data) {
        out.push({
          url: `${baseUrl}${productPath({ id: p.id, name: p.name, slug: p.slug, importChina: p.import_china })}`,
          lastModified: p.updated_at ? new Date(p.updated_at) : now,
          changeFrequency: 'weekly',
          priority: 0.8,
        })
      }
      if (data.length < 1000) break
    }
  } catch {
    // pages and departments only
  }

  // Next.js writes the URLs into the XML as they are: a bare & (…&subCategory=…) breaks the file for Google
  return out.map((e) => ({ ...e, url: e.url.replace(/&(?!amp;)/g, '&amp;') }))
}
