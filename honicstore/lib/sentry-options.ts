import type { ErrorEvent } from '@sentry/nextjs'

/**
 * Sentry (error tracking only): which page or API broke and why, so it can be fixed fast.
 * - Errors only: no performance tracing, no session replay (stays inside the free plan, no screen recording).
 * - No personal data: no IP, cookies, request bodies, emails or phone numbers.
 * - On for the live site only (VERCEL_ENV=production); NEXT_PUBLIC_SENTRY_DEBUG=1 turns it on for a local test.
 */
const DSN = process.env.NEXT_PUBLIC_SENTRY_DSN
const ENV = process.env.NEXT_PUBLIC_VERCEL_ENV || process.env.VERCEL_ENV || process.env.NODE_ENV
const ON = !!DSN && (ENV === 'production' || process.env.NEXT_PUBLIC_SENTRY_DEBUG === '1')

const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/g
const PHONE = /(\+?255|0)[67]\d{8}/g
const scrub = (s?: string) => (s ? s.replace(EMAIL, '[email]').replace(PHONE, '[phone]') : s)

function beforeSend(event: ErrorEvent): ErrorEvent | null {
  if (event.user) event.user = { id: event.user.id }
  if (event.request) {
    delete event.request.cookies
    delete event.request.data
    if (event.request.headers) {
      for (const h of Object.keys(event.request.headers)) if (/cookie|authorization|x-forwarded-for|x-real-ip/i.test(h)) delete event.request.headers[h]
    }
    if (event.request.query_string) event.request.query_string = '[removed]'
    event.request.url = event.request.url?.split('?')[0]
  }
  event.message = scrub(event.message)
  for (const ex of event.exception?.values || []) ex.value = scrub(ex.value)
  return event
}

export const sentryOptions = {
  dsn: DSN,
  enabled: ON,
  environment: ENV,
  sendDefaultPii: false,
  tracesSampleRate: 0,
  maxBreadcrumbs: 30,
  // browser noise that is not a fault of the shop
  ignoreErrors: [
    'ResizeObserver loop limit exceeded',
    'ResizeObserver loop completed with undelivered notifications',
    'Non-Error promise rejection captured',
    /^Script error\.?$/,
    /extension:\/\//,
    'NEXT_NOT_FOUND',
    'NEXT_REDIRECT',
  ],
  denyUrls: [/^chrome-extension:\/\//, /^moz-extension:\/\//, /^safari-extension:\/\//],
  beforeSend,
}
