import { NextRequest, NextResponse } from 'next/server'
import { enhancedRateLimit } from '@/lib/enhanced-rate-limit'
import { clientIp } from '@/lib/client-ip'
import { READ_TYPES, readList } from '@/lib/store-read'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 60

const fail = (error: string, status = 400) => NextResponse.json({ error }, { status, headers: { 'Cache-Control': 'no-store' } })

// each read costs an AI call: a few per person is plenty (memory per server instance)
const recent = new Map<string, number[]>()
const tooMany = (ip: string) => {
  const now = Date.now(), list = (recent.get(ip) || []).filter((t) => now - t < 10 * 60_000)
  list.push(now); recent.set(ip, list)
  if (recent.size > 5000) recent.clear()
  return list.length > 12
}

/**
 * POST /api/store/read {mimeType, data (base64)} or {text} -> the items on a customer's list (photo, PDF,
 * text or voice), each matched to a shelf product or to none. Nothing is saved.
 */
export async function POST(request: NextRequest) {
  const limit = await enhancedRateLimit(request)
  if (!limit.allowed || tooMany(clientIp(request) || 'unknown')) return fail('Too many lists in a short time. Wait a few minutes, or add items by search.', 429)
  const b = (await request.json().catch(() => null)) as { mimeType?: unknown; data?: unknown; text?: unknown } | null
  if (!b) return fail('Nothing was sent.')

  let input: { mimeType: string; data: string } | { text: string }
  if (typeof b.text === 'string') {
    if (!b.text.trim()) return fail('The list is empty.')
    input = { text: b.text }
  } else {
    const mimeType = String(b.mimeType || '').toLowerCase().split(';')[0].trim()
    const data = typeof b.data === 'string' ? b.data.replace(/^data:[^,]*,/, '') : ''
    if (!READ_TYPES[mimeType]) return fail('Send a photo, a PDF, a text file or a voice recording.')
    if (!data || data.length > 5_500_000) return fail('The file is too big. Send a smaller photo or a shorter recording.')
    input = READ_TYPES[mimeType] === 'text' ? { text: Buffer.from(data, 'base64').toString('utf8') } : { mimeType, data }
  }

  try {
    const items = await readList(input)
    if (!items) return fail('Could not read it. Try a clearer photo, or add items by search.', 502)
    return NextResponse.json({
      items: items.map((i) => ({ text: i.text, quantity: i.quantity, product: i.product, optionId: i.optionId })),
    }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (e) {
    console.error('[store read]', e instanceof Error ? e.message : e)
    return fail('Could not read it right now. Add items by search, or ask at the counter.', 503)
  }
}
