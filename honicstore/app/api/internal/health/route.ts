import { NextResponse } from 'next/server'
import { getSupabaseClient } from '@/lib/supabase-server'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

/**
 * GET /api/internal/health -> 200 {"ok":true} when the shop and its database answer, 503 otherwise.
 * For the uptime monitor (under /api/internal/, which the firewall lets through without the bot check).
 * Says nothing about the setup; one tiny read per call.
 */
export async function GET() {
  const headers = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' }
  try {
    const { error } = await getSupabaseClient().from('products').select('id', { head: true, count: 'planned' }).limit(1).abortSignal(AbortSignal.timeout(8000))
    if (error) return NextResponse.json({ ok: false, part: 'database' }, { status: 503, headers })
    return NextResponse.json({ ok: true }, { headers })
  } catch {
    return NextResponse.json({ ok: false, part: 'database' }, { status: 503, headers })
  }
}
