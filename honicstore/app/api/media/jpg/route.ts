import { NextRequest, NextResponse } from 'next/server'
import sharp from 'sharp'
import { enhancedRateLimit } from '@/lib/enhanced-rate-limit'

export const runtime = 'nodejs'

/**
 * GET /api/media/jpg?u=<picture link in the shop's own storage>&w=800
 * Returns that picture as a JPEG. WhatsApp only shows JPEG/PNG pictures in messages, and many shop
 * photos are WebP. Only pictures from this project's public storage are accepted (never other sites),
 * so this can't be used to fetch or relay anything else. Cached for a day.
 */
const MAX_BYTES = 15 * 1024 * 1024

export async function GET(request: NextRequest) {
  const limit = await enhancedRateLimit(request)
  if (!limit.allowed) return new NextResponse('Too many requests', { status: 429 })
  const u = request.nextUrl.searchParams.get('u') || ''
  const w = Math.min(1600, Math.max(200, Number(request.nextUrl.searchParams.get('w')) || 800))
  const base = `${(process.env.NEXT_PUBLIC_SUPABASE_URL || '').replace(/\/$/, '')}/storage/v1/object/public/`
  if (!base.startsWith('https://') || !u.startsWith(base) || u.includes('..') || u.length > 600) return new NextResponse('Not found', { status: 404 })

  const res = await fetch(u, { cache: 'no-store' }).catch(() => null)
  if (!res?.ok || !res.body) return new NextResponse('Not found', { status: 404 })
  if (Number(res.headers.get('content-length') || 0) > MAX_BYTES) return new NextResponse('Too large', { status: 413 })
  const input = Buffer.from(await res.arrayBuffer())
  if (input.length > MAX_BYTES) return new NextResponse('Too large', { status: 413 })
  try {
    const jpg = await sharp(input, { animated: false, limitInputPixels: 60_000_000 }).rotate()
      .resize({ width: w, height: w, fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#ffffff' }).jpeg({ quality: 85, mozjpeg: true }).toBuffer()
    return new NextResponse(new Uint8Array(jpg), {
      headers: {
        'Content-Type': 'image/jpeg',
        'Cache-Control': 'public, max-age=86400, s-maxage=86400',
        'X-Content-Type-Options': 'nosniff',
        'Content-Disposition': 'inline; filename="honic.jpg"',
      },
    })
  } catch {
    return new NextResponse('Not an image', { status: 415 })
  }
}
