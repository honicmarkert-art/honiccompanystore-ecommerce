/**
 * Server-side error reports to Sentry without the full @sentry/nextjs server package
 * (that package pushed the Vercel build past its memory limit).
 * Same rules as lib/sentry-options.ts: errors only, live site only, no personal data
 * (no IP, cookies, headers, query strings or request bodies; emails and phone numbers scrubbed).
 */
const DSN = process.env.NEXT_PUBLIC_SENTRY_DSN
const ENV = process.env.VERCEL_ENV || process.env.NODE_ENV
const ON = !!DSN && (ENV === 'production' || process.env.NEXT_PUBLIC_SENTRY_DEBUG === '1')

const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/g
const PHONE = /(\+?255|0)[67]\d{8}/g
const scrub = (s: string) => s.replace(EMAIL, '[email]').replace(PHONE, '[phone]')

// errors Next.js uses for control flow, not real faults
const IGNORE = /NEXT_NOT_FOUND|NEXT_REDIRECT|NEXT_HTTP_ERROR_FALLBACK|DYNAMIC_SERVER_USAGE/

function parseDsn(dsn: string) {
  const u = new URL(dsn)
  const projectId = u.pathname.replace(/^\//, '')
  return { url: `${u.protocol}//${u.host}/api/${projectId}/envelope/`, key: u.username, dsn }
}

function frames(stack?: string) {
  if (!stack) return undefined
  const out: { function?: string; filename?: string; lineno?: number; colno?: number; in_app?: boolean }[] = []
  for (const line of stack.split('\n').slice(1, 40)) {
    const m = line.match(/^\s*at (?:(.+?) \()?(.+?):(\d+):(\d+)\)?$/)
    if (!m) continue
    const filename = m[2]
    out.push({ function: m[1] || '?', filename, lineno: Number(m[3]), colno: Number(m[4]), in_app: !/node_modules|node:/.test(filename) })
  }
  return out.length ? { frames: out.reverse() } : undefined // Sentry wants oldest frame first
}

type ReqInfo = { path?: string; method?: string }
type Ctx = { routerKind?: string; routePath?: string; routeType?: string; renderSource?: string }

export async function reportServerError(err: unknown, request?: ReqInfo, context?: Ctx) {
  if (!ON || !DSN) return
  try {
    const e = err instanceof Error ? err : new Error(String(err))
    if (IGNORE.test(e.message) || IGNORE.test(String((e as { digest?: string }).digest || ''))) return
    const { url, key, dsn } = parseDsn(DSN)
    const id = crypto.randomUUID().replace(/-/g, '')
    const path = (request?.path || '').split('?')[0]
    const event = {
      event_id: id,
      timestamp: Date.now() / 1000,
      platform: 'node',
      level: 'error',
      environment: ENV,
      server_name: 'vercel',
      transaction: context?.routePath || path,
      tags: {
        runtime: process.env.NEXT_RUNTIME || 'nodejs',
        route_type: context?.routeType || 'unknown',
        router: context?.routerKind || 'unknown',
      },
      request: { url: path, method: request?.method },
      exception: { values: [{ type: e.name || 'Error', value: scrub(e.message || ''), stacktrace: frames(e.stack) }] },
    }
    const body = `${JSON.stringify({ event_id: id, dsn, sent_at: new Date().toISOString() })}\n${JSON.stringify({ type: 'event' })}\n${JSON.stringify(event)}\n`
    await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-sentry-envelope', 'X-Sentry-Auth': `Sentry sentry_version=7, sentry_key=${key}, sentry_client=honic-server/1.0` },
      body,
      signal: AbortSignal.timeout(3000),
    })
  } catch {
    // reporting must never break the page
  }
}
