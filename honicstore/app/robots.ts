import { MetadataRoute } from 'next'

/**
 * Google may read the shop's public pages only. Private and personal areas are kept out:
 * accounts, sign-in, cart, checkout, order pages, and the seller (supplier/winga) dashboards.
 * The admin is a separate site (its own address) that answers every request with noindex.
 */
export default function robots(): MetadataRoute.Robots {
  const baseUrl = process.env.NEXT_PUBLIC_SITE_URL || process.env.NEXT_PUBLIC_APP_URL || process.env.NEXT_PUBLIC_WEBSITE_URL || 'https://www.honiccompanystore.com'

  return {
    rules: {
      userAgent: '*',
      allow: '/',
      disallow: [
        '/api/', '/admin', '/auth/', '/account', '/cart', '/checkout', '/orders',
        '/supplier/', '/winga/', '/store', '/email-preferences', '/newsletter/', '/unauthorized', '/error',
      ],
    },
    sitemap: `${baseUrl}/sitemap.xml`,
  }
}
