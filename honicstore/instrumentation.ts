import { reportServerError } from '@/lib/sentry-server'

/** Error tracking without a Sentry package (see lib/error-report.ts): browser errors in instrumentation-client.ts, server errors here. */
export async function register() {}

// errors thrown while rendering pages or running API routes
export const onRequestError = reportServerError
