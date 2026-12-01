import { NextRequest, NextResponse } from 'next/server'
import { getSupabaseClient } from '@/lib/supabase-server'

export const runtime = 'nodejs'
export const revalidate = 60

/**
 * GET /api/promo-ads -> live ads for the shop's ad spots (pop-up, announcement bar, in-feed cards,
 * home and China banners). Only switched-on ads inside their dates. Cached for a minute.
 */
const SPOTS = ['popup', 'top_bar', 'feed', 'hero', 'china'] as const

export async function GET(_request: NextRequest) {
  const now = new Date().toISOString()
  const { data, error } = await getSupabaseClient().from('advertisements')
    .select('id, title, description, media_url, media_type, link_url, placement, display_order, cta_label, coupon_code, starts_at, ends_at')
    .eq('is_active', true).in('placement', SPOTS as unknown as string[])
    .order('display_order', { ascending: true }).limit(60)
  if (error) return NextResponse.json({ ads: [] }, { headers: { 'Cache-Control': 'public, s-maxage=30' } })
  const ads = (data || []).filter((a) => (!a.starts_at || a.starts_at <= now) && (!a.ends_at || a.ends_at > now))
    .map(({ starts_at: _s, ends_at: _e, ...a }) => { void _s; void _e; return a })
  return NextResponse.json({ ads }, { headers: { 'Cache-Control': 'public, s-maxage=60, stale-while-revalidate=300' } })
}
