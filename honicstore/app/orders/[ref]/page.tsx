import type { Metadata } from 'next'
import { OrderLinkView } from './order-link-view'
import { getOrderView } from '@/lib/order-view'
import { normalizeReference } from '@/lib/invoice-pdf'

// Private page (the link is the key): never indexed, never shared with other sites via the referrer
export const metadata: Metadata = {
  title: 'Your order | Honic Market',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
}

export default async function Page({ params }: { params: Promise<{ ref: string }> }) {
  const { ref } = await params
  // Loaded here so the order arrives with the page (no spinner, then a second request, on slow phones).
  // A database hiccup leaves it undefined, and the browser then loads it as before.
  const key = normalizeReference(ref)
  const initialOrder = key ? await getOrderView(key).catch(() => undefined) : null
  return <OrderLinkView reference={ref} initialOrder={initialOrder} />
}
