import * as Sentry from '@sentry/nextjs'
import { sentryOptions } from '@/lib/sentry-options'

// Browser errors (see lib/sentry-options.ts: errors only, no personal data, live site only)
Sentry.init(sentryOptions)
