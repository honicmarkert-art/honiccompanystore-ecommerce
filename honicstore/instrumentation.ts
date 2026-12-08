import * as Sentry from '@sentry/nextjs'
import { sentryOptions } from '@/lib/sentry-options'

/** Server and edge errors (see lib/sentry-options.ts) */
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs' || process.env.NEXT_RUNTIME === 'edge') Sentry.init(sentryOptions)
}

// errors thrown while rendering pages or running API routes
export const onRequestError = Sentry.captureRequestError
