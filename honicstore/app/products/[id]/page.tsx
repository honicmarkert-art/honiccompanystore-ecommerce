import { Suspense } from 'react'
import type { Metadata } from 'next'
import { notFound, redirect } from 'next/navigation'
import { ProductDetailErrorBoundary } from '@/components/product-detail-error-boundary'
import { getProductDetail } from '@/lib/product-detail'
import { getCategories } from '@/lib/product-search'
import { jsonLdName, returnPolicy, shippingDetails } from '@/lib/product-jsonld'
import { ProductDetailClient, ProductDetailFallback } from './_components/product-detail-client'
import { productPath } from '@/lib/product-url'

/**
 * Product detail page.
 *
 * The product is loaded on the server (shared loader + in-memory cache), so the
 * HTML arrives with the product already rendered: no blank spinner, faster first
 * paint, and proper SEO / link-preview metadata. Reviews, supplier info, sold
 * count and related products load in the browser afterwards without blocking.
 */

type Params = { params: Promise<{ id: string }> }
// Built once and kept for 5 minutes (refreshed sooner when the admin saves the product): every view and
// every search-engine visit no longer runs on the server, which is what used up the hosting CPU allowance.
export const revalidate = 300
// No product is built in advance; each is built on its first visit, then served from the cache
export function generateStaticParams() { return [] }

// /products/2-some-slug → "2"
// a broken link (e.g. a lone %) must show "not found", not crash the page
const safeDecode = (raw: string) => { try { return decodeURIComponent(raw) } catch { return raw } }
const parseId = (raw: string) => (safeDecode(raw).match(/^\d+/) || [''])[0]

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || process.env.NEXT_PUBLIC_APP_URL || 'https://www.honiccompanystore.com'

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { id } = await params
  const product = await getProductDetail(parseId(id)).catch(() => null)
  if (!product) return { title: 'Product not found | Honic Market' }

  const description = (product.description || `${product.name} — buy online at Honic Market, delivered across Tanzania.`)
    .replace(/\s+/g, ' ')
    .slice(0, 160)
  const image = product.image && /^https?:\/\//.test(product.image) ? product.image : undefined
  const url = `${siteUrl}${productPath(product)}`

            return {
    title: `${product.name} | Honic Market`,
    description,
    alternates: { canonical: url },
    openGraph: { title: product.name, description, url, type: 'website', images: image ? [{ url: image }] : undefined },
    twitter: { card: image ? 'summary_large_image' : 'summary', title: product.name, description, images: image ? [image] : undefined },
  }
}

export default async function ProductDetailPage({ params }: Params) {
  // returnTo / from in the address are read by the browser (ProductDetailClient), so this page can be cached
  const { id } = await params
  const productId = parseId(id)
  // A missing product is a 404 (not-found.tsx); a database error is NOT, so it goes to the error page instead
  const product = productId ? await getProductDetail(productId) : null
  if (!product) notFound()
  // items imported to order from China have their own product page (shipping by air / sea)
  if (product.importChina) redirect(`/buy-from-china/${product.id}`)
  // Category slug for the breadcrumb / related products. Matched by the category NAME the shopper sees:
  // ~30% of products have a category_id that contradicts their category name (data issue), so the id
  // alone could link to the wrong category. The id is only used when its name agrees.
  let categorySlug: string | null = null
  if (product?.category) {
    const cats = await getCategories().catch(() => [])
    const text = product.category.trim().toLowerCase()
    const byName = cats.find((c) => c.name.trim().toLowerCase() === text)
    const byId = cats.find((c) => c.id === product.category_id)
    categorySlug = byName?.slug || (byId && byId.name.trim().toLowerCase() === text ? byId.slug : null)
  }

  // Structured data for search results (price, availability, rating)
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: jsonLdName(product.name),
    image: product.image && /^https?:\/\//.test(product.image) ? [product.image] : undefined,
    description: product.description?.slice(0, 500) || undefined,
    sku: product.sku || undefined,
    brand: product.brand ? { '@type': 'Brand', name: product.brand } : undefined,
    aggregateRating: product.rating && product.reviews ? { '@type': 'AggregateRating', ratingValue: product.rating, reviewCount: product.reviews } : undefined,
    offers: {
      '@type': 'Offer',
      priceCurrency: 'TZS',
      price: product.price,
      availability: product.inStock ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
      url: `${siteUrl}${productPath(product)}`,
      shippingDetails: shippingDetails(product, siteUrl),
      hasMerchantReturnPolicy: returnPolicy(siteUrl),
    },
  }
                
                return (
      <ProductDetailErrorBoundary>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }} />
      <Suspense fallback={<ProductDetailFallback />}>
        <ProductDetailClient key={product.id} initialProduct={product} categorySlug={categorySlug} />
      </Suspense>
      </ProductDetailErrorBoundary>
  )
}
