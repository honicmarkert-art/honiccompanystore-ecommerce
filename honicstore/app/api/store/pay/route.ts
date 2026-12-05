import { NextRequest, NextResponse } from 'next/server'
import { getSupabaseClient } from '@/lib/supabase-server'
import { enhancedRateLimit } from '@/lib/enhanced-rate-limit'

export const dynamic = 'force-dynamic'

const fail = (error: string, status = 400) => NextResponse.json({ error }, { status, headers: { 'Cache-Control': 'no-store' } })

/**
 * POST /api/store/pay {reference, phone} -> gets an in-store order ready to be paid by phone: saves the number
 * that should get the payment request. The page then sends the request (/api/payment/snippe), as checkout does.
 */
export async function POST(request: NextRequest) {
  const limit = await enhancedRateLimit(request)
  if (!limit.allowed) return fail('Too many tries. Wait a minute and try again.', 429)
  const b = (await request.json().catch(() => null)) as { reference?: unknown; phone?: unknown } | null
  const reference = String(b?.reference || '').trim()
  const digits = String(b?.phone || '').replace(/\D/g, '')
  const local = digits.startsWith('255') ? digits.slice(3) : digits.startsWith('0') ? digits.slice(1) : digits
  if (!/^[0-9a-f]{32}$/i.test(reference)) return fail('Order not found', 404)
  if (!/^[67]\d{8}$/.test(local)) return fail('Type your mobile money number, like 0712 345 678.')
  const { data, error } = await getSupabaseClient().rpc('store_order_phone', { p_reference: reference, p_phone: `255${local}` })
  if (error) return error.code === 'P0001' ? fail(error.message) : fail('Could not start the payment. Try again.', 500)
  return NextResponse.json({ total: Math.round(Number((data as { total: number }).total)) }, { headers: { 'Cache-Control': 'no-store' } })
}
