import { reportServerError } from '@/lib/sentry-server'

/** Browser errors use @sentry/nextjs (instrumentation-client.ts); server errors use a small reporter (lib/sentry-server.ts). */
export async function register() {}

// errors thrown while rendering pages or running API routes
export const onRequestError = reportServerError
