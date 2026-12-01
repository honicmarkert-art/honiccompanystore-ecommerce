import { NextRequest, NextResponse } from 'next/server'
import { getSupabaseClient } from '@/lib/supabase-server'
import { enhancedRateLimit } from '@/lib/enhanced-rate-limit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** POST /api/promo-ads/track { id, kind: 'view' | 'click' } -> counts how often an ad is seen and tapped. */
export async function POST(request: NextRequest) {
  const limit = await enhancedRateLimit(request)
  if (!limit.allowed) return new NextResponse(null, { status: 204 })
  const b = await request.json().catch(() => null)
  const id = Number(b?.id)
  const kind = b?.kind === 'click' ? 'click' : b?.kind === 'view' ? 'view' : null
  if (!Number.isInteger(id) || id <= 0 || !kind) return new NextResponse(null, { status: 204 })
  await getSupabaseClient().rpc('ad_track', { p_id: id, p_kind: kind }).then(() => null, () => null)
  return new NextResponse(null, { status: 204 })
}
