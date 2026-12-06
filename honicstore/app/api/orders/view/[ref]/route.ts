import { NextRequest, NextResponse } from 'next/server'
import { getOrderView } from '@/lib/order-view'
import { enhancedRateLimit, logSecurityEvent } from '@/lib/enhanced-rate-limit'
import { normalizeReference } from '@/lib/invoice-pdf'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

/**
 * GET /api/orders/view/[ref] -> order summary for the payment result page and the guest order page.
 * The summary itself is built in lib/order-view.ts (shared with the server-rendered order page).
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ ref: string }> }) {
  const limit = await enhancedRateLimit(request)
  if (!limit.allowed) {
    logSecurityEvent('RATE_LIMIT_EXCEEDED', { endpoint: '/api/orders/view/[ref]', reason: limit.reason }, request)
    return NextResponse.json({ error: 'Too many requests. Please wait and try again.' }, { status: 429, headers: { 'Retry-After': String(limit.retryAfter || 60) } })
  }
  const ref = normalizeReference((await params).ref)
  if (!ref) return NextResponse.json({ error: 'Order not found' }, { status: 404 })

  const order = await getOrderView(ref)
  if (!order) return NextResponse.json({ error: 'Order not found' }, { status: 404 })
  return NextResponse.json({ order }, { headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } })
}
