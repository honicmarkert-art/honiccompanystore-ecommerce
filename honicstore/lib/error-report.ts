/**
 * Error tracking: sends crash reports to Sentry with a plain fetch (no Sentry package:
 * @sentry/nextjs pushed the Vercel build past its memory limit). Works in the browser and on the server.
 * - Errors only, live site only (VERCEL_ENV=production; NEXT_PUBLIC_SENTRY_DEBUG=1 turns it on for a local test).
 * - No personal data: no IP, cookies, headers, query strings or request bodies; emails and phone numbers scrubbed.
 */
const DSN = process.env.NEXT_PUBLIC_SENTRY_DSN
const ENV = process.env.NEXT_PUBLIC_VERCEL_ENV || process.env.VERCEL_ENV || process.env.NODE_ENV
const ON = !!DSN && (ENV === 'production' || process.env.NEXT_PUBLIC_SENTRY_DEBUG === '1')

const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/g
const PHONE = /(\+?255|0)[67]\d{8}/g
const scrub = (s: string) => s.replace(EMAIL, '[email]').replace(PHONE, '[phone]')

// control-flow errors from Next.js and browser noise that is not a fault of the shop
const IGNORE = [
  /NEXT_NOT_FOUND|NEXT_REDIRECT|NEXT_HTTP_ERROR_FALLBACK|DYNAMIC_SERVER_USAGE/,
  /ResizeObserver loop/,
  /Non-Error promise rejection captured/,
  /^Script error\.?$/,
  /(chrome|moz|safari)-extension:\/\//,
]

const sent = new Set<string>()
let count = 0

function frames(stack?: string) {
  if (!stack) return undefined
  const out: { function: string; filename: string; lineno: number; colno: number; in_app: boolean }[] = []
  for (const line of stack.split('\n').slice(0, 40)) {
    // V8: "    at fn (file:1:2)" / "    at file:1:2"; Firefox/Safari: "fn@file:1:2"
    const m = line.match(/^\s*at (?:(.+?) \()?(.+?):(\d+):(\d+)\)?$/) || line.match(/^(.*?)@(.+?):(\d+):(\d+)$/)
    if (!m) continue
    const filename = m[2].split('?')[0]
    out.push({ function: m[1] || '?', filename, lineno: Number(m[3]), colno: Number(m[4]), in_app: !/node_modules|node:|extension:\/\//.test(filename) })
  }
  return out.length ? { frames: out.reverse() } : undefined // Sentry wants the oldest frame first
}

export type ReportExtra = { platform?: 'javascript' | 'node'; path?: string; method?: string; route?: string; tags?: Record<string, string> }

export async function reportError(err: unknown, extra: ReportExtra = {}) {
  if (!ON || !DSN) return
  try {
    const e = err instanceof Error ? err : new Error(typeof err === 'string' ? err : 'Non-Error thrown')
    const message = e.message || ''
    const digest = String((e as { digest?: string }).digest || '')
    if (IGNORE.some((r) => r.test(message) || r.test(digest) || r.test(e.stack || ''))) return
    // at most 10 reports per page load / server instance, and never the same one twice
    const key = `${e.name}:${message}:${extra.path || ''}`
    if (sent.has(key) || count >= 10) return
    sent.add(key)
    count++

    const u = new URL(DSN)
    const id = crypto.randomUUID().replace(/-/g, '')
    const path = (extra.path || (typeof window !== 'undefined' ? window.location.pathname : '')).split('?')[0]
    const event = {
      event_id: id,
      timestamp: Date.now() / 1000,
      platform: extra.platform || (typeof window !== 'undefined' ? 'javascript' : 'node'),
      level: 'error',
      environment: ENV,
      transaction: extra.route || path,
      tags: { ...(extra.tags || {}), ...(digest ? { digest } : {}) },
      request: { url: path, method: extra.method },
      exception: { values: [{ type: e.name || 'Error', value: scrub(message), stacktrace: frames(e.stack) }] },
    }
    const body = `${JSON.stringify({ event_id: id, dsn: DSN, sent_at: new Date().toISOString() })}\n${JSON.stringify({ type: 'event' })}\n${JSON.stringify(event)}\n`
    await fetch(`${u.protocol}//${u.host}/api/${u.pathname.replace(/^\//, '')}/envelope/?sentry_version=7&sentry_key=${u.username}&sentry_client=honic%2F1.0`, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=UTF-8' }, // a "simple" request: no CORS pre-flight from the browser
      body,
      keepalive: true,
    })
  } catch {
    // reporting must never break the page
  }
}
