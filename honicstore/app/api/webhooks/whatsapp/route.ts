import { NextRequest, NextResponse } from 'next/server'
import { createHmac, timingSafeEqual } from 'crypto'
import { getSupabaseClient } from '@/lib/supabase-server'
import { sendTextIfWindowOpen } from '@/lib/whatsapp'
import { logger } from '@/lib/logger'
import { sendAdminWhatsappNotice } from '@/lib/user-email-service'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

/**
 * Meta WhatsApp webhook.
 *  GET  : subscription check (hub.verify_token must equal WHATSAPP_VERIFY_TOKEN)
 *  POST : signed by Meta (X-Hub-Signature-256 = HMAC-SHA256 of the body with WHATSAPP_APP_SECRET).
 *         - incoming messages: saved for the admin inbox (text, or the media id of photos/documents),
 *           the team gets an email when a customer starts writing; opens the 24 h reply window; STOP / ACHA / SITISHA opt out of offers,
 *           START / ANZA opt back in (both confirmed with a short reply)
 *         - statuses: sent / delivered / read / failed are saved on whatsapp_messages
 */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const token = process.env.WHATSAPP_VERIFY_TOKEN
  if (token && sp.get('hub.mode') === 'subscribe' && sp.get('hub.verify_token') === token) {
    return new NextResponse(sp.get('hub.challenge') || '', { status: 200 })
  }
  return new NextResponse('Forbidden', { status: 403 })
}

function signedByMeta(raw: string, header: string | null) {
  const secret = process.env.WHATSAPP_APP_SECRET
  if (!secret || !header?.startsWith('sha256=')) return false
  const expected = Buffer.from('sha256=' + createHmac('sha256', secret).update(raw).digest('hex'))
  const got = Buffer.from(header)
  return expected.length === got.length && timingSafeEqual(expected, got)
}

const STOP = /^(stop|unsubscribe|acha|sitisha|simamisha)$/i

type Incoming = { body: string | null; media_type: string | null; media_id: string | null; media_mime: string | null; media_name: string | null }
/** What the customer sent, in a form the inbox can show. Media stay at Meta; the admin fetches them by id. */
function readIncoming(m: any): Incoming { // eslint-disable-line @typescript-eslint/no-explicit-any -- Meta's payload shape
  const none = { media_type: null, media_id: null, media_mime: null, media_name: null }
  const t = String(m?.type || '')
  if (t === 'text') return { body: String(m.text?.body || ''), ...none }
  if (t === 'button') return { body: String(m.button?.text || ''), ...none }
  if (t === 'interactive') return { body: String(m.interactive?.button_reply?.title || m.interactive?.list_reply?.title || ''), ...none }
  if (['image', 'video', 'audio', 'document', 'sticker'].includes(t)) {
    const x = m[t] || {}
    return { body: x.caption ? String(x.caption) : null, media_type: t, media_id: x.id ? String(x.id) : null, media_mime: x.mime_type ? String(x.mime_type) : null, media_name: x.filename ? String(x.filename).slice(0, 200) : null }
  }
  if (t === 'location') {
    const l = m.location || {}
    return { body: `📍 ${[l.name, l.address].filter(Boolean).join(', ')} https://maps.google.com/?q=${Number(l.latitude)},${Number(l.longitude)}`.trim(), ...none }
  }
  if (t === 'reaction') return { body: m.reaction?.emoji ? `Reacted ${m.reaction.emoji}` : 'Removed a reaction', ...none }
  if (t === 'contacts') return { body: `Contact card: ${(m.contacts || []).map((c: { name?: { formatted_name?: string } }) => c.name?.formatted_name).filter(Boolean).join(', ') || 'contact'}`, ...none }
  return { body: `[${t || 'unsupported'} message]`, ...none }
}
const QUIET_MS = 30 * 60 * 1000 // one email per conversation burst, not per message
const START = /^(start|subscribe|anza|endelea)$/i

export async function POST(request: NextRequest) {
  const raw = await request.text()
  if (!signedByMeta(raw, request.headers.get('x-hub-signature-256'))) return new NextResponse('Invalid signature', { status: 401 })
  let body: any // eslint-disable-line @typescript-eslint/no-explicit-any -- Meta's payload shape
  try { body = JSON.parse(raw) } catch { return new NextResponse('Bad JSON', { status: 400 }) }
  const supabase = getSupabaseClient()
  const now = new Date().toISOString()

  try {
    for (const entry of body?.entry || []) {
      for (const change of entry?.changes || []) {
        const v = change?.value || {}
        // delivery statuses for messages we sent
        for (const s of v.statuses || []) {
          if (!s?.id) continue
          const error = s.errors?.[0] ? `${s.errors[0].code}: ${s.errors[0].title || s.errors[0].message || ''}`.slice(0, 300) : null
          await supabase.from('whatsapp_messages').update({ status: s.status, error, updated_at: now }).eq('wa_message_id', s.id)
        }
        // incoming messages
        for (const m of v.messages || []) {
          const phone = String(m?.from || '').replace(/\D/g, '')
          if (!phone) continue
          const name = v.contacts?.find((c: { wa_id?: string }) => c.wa_id === phone)?.profile?.name || null
          // Meta can deliver the same message twice: keep it once and act on it once
          const incoming = readIncoming(m)
          const { data: saved } = await supabase.from('whatsapp_messages').upsert({
            wa_message_id: m?.id ? String(m.id) : null, phone, kind: 'inbound', direction: 'in', status: 'received',
            body: incoming.body ? incoming.body.slice(0, 4000) : null, media_type: incoming.media_type, media_id: incoming.media_id,
            media_mime: incoming.media_mime, media_name: incoming.media_name,
          }, { onConflict: 'wa_message_id', ignoreDuplicates: true }).select('id')
          if (m?.id && !saved?.length) continue

          const { data: existing } = await supabase.from('whatsapp_contacts').select('phone, name, last_inbound_at').eq('phone', phone).maybeSingle()
          const base = { phone, last_inbound_at: now, updated_at: now, ...(name ? { name } : {}) }
          await (existing ? supabase.from('whatsapp_contacts').update(base).eq('phone', phone) : supabase.from('whatsapp_contacts').insert({ ...base, source: 'whatsapp' }))
          const quiet = !existing?.last_inbound_at || Date.now() - new Date(existing.last_inbound_at).getTime() > QUIET_MS
          if (quiet) await sendAdminWhatsappNotice({ phone, name: name || existing?.name || null, text: incoming.body || (incoming.media_type ? `[${incoming.media_type}]` : '') }).catch(() => null)

          const word = String(m?.text?.body || m?.button?.text || '').trim()
          if (STOP.test(word)) {
            await supabase.from('whatsapp_contacts').update({ marketing_opt_in: false, opted_out_at: now }).eq('phone', phone)
            await sendTextIfWindowOpen(phone, 'Umeondolewa kwenye ofa za WhatsApp. Utaendelea kupata taarifa za oda zako tu. Tuma ANZA kurudi.\nYou will no longer get offers on WhatsApp. Order updates continue. Send START to join again.', { kind: 'opt_out' })
          } else if (START.test(word)) {
            await supabase.from('whatsapp_contacts').update({ marketing_opt_in: true, marketing_opted_in_at: now, opted_out_at: null }).eq('phone', phone)
            await sendTextIfWindowOpen(phone, 'Karibu tena! Utapata ofa na bidhaa mpya za Honic. Tuma STOP kusitisha wakati wowote.\nYou will get Honic offers and new arrivals. Send STOP any time to stop.', { kind: 'opt_in' })
          }
        }
      }
    }
  } catch (error) {
    logger.error('WhatsApp webhook failed:', error)
  }
  // always 200 so Meta does not keep retrying
  return NextResponse.json({ received: true })
}
