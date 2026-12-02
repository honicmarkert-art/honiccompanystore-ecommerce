import { NextRequest, NextResponse } from 'next/server'
import { enhancedRateLimit } from '@/lib/enhanced-rate-limit'
import { DocError, readDocument, type DocInput } from '@/lib/doc-text'
import { readShoppingList } from '@/lib/list-import'

/**
 * POST /api/search/list — "Shop from your list".
 * Body: multipart form with `file` (Excel, CSV, PDF, Word, PowerPoint, text, photo…, up to 10 MB)
 * or `text` (a pasted list). The AI reads the items; each is matched to store products.
 * Returns { items: [{ line, name, qty, note, search, exact, matches: [product…] }] }. Rate-limited (paid AI).
 */
export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 60

const MAX_BYTES = 10 * 1024 * 1024

export async function POST(request: NextRequest) {
  const limit = await enhancedRateLimit(request)
  if (!limit.allowed) {
    return NextResponse.json({ error: 'Too many lists at once. Please wait a minute.' }, { status: 429, headers: { 'Retry-After': String(limit.retryAfter || 60) } })
  }
  if (!process.env.GEMINI_API_KEY?.trim()) return NextResponse.json({ error: 'List reading is not available right now.' }, { status: 503 })

  let doc: DocInput
  try {
    const form = await request.formData()
    const file = form.get('file')
    const pasted = String(form.get('text') || '').trim()
    if (file && typeof file !== 'string' && file.size > 0) {
      if (file.size > MAX_BYTES) return NextResponse.json({ error: 'That file is too big (10 MB at most).' }, { status: 413 })
      doc = readDocument(Buffer.from(await file.arrayBuffer()), file.name || 'list', file.type || '')
    } else if (pasted.length >= 2) {
      doc = { kind: 'text', text: pasted.slice(0, 30_000), label: 'pasted list' }
    } else {
      return NextResponse.json({ error: 'Add a file or paste your list.' }, { status: 400 })
    }
  } catch (e) {
    return NextResponse.json({ error: e instanceof DocError ? e.message : 'We could not read that file.' }, { status: 400 })
  }

  try {
    const items = await readShoppingList(doc)
    if (!items.length) return NextResponse.json({ error: 'We could not find any products in that document. Try a clearer file or type the list.' }, { status: 422 })
    return NextResponse.json({ items }, { headers: { 'Cache-Control': 'no-store' } })
  } catch {
    return NextResponse.json({ error: 'Reading the list failed. Please try again.' }, { status: 500 })
  }
}
