import { reportError } from '@/lib/error-report'

type ReqInfo = { path?: string; method?: string }
type Ctx = { routerKind?: string; routePath?: string; routeType?: string }

/** Next.js onRequestError hook: errors thrown while rendering pages or running API routes. */
export function reportServerError(err: unknown, request?: ReqInfo, context?: Ctx) {
  return reportError(err, {
    platform: 'node',
    path: request?.path,
    method: request?.method,
    route: context?.routePath,
    tags: { runtime: process.env.NEXT_RUNTIME || 'nodejs', route_type: context?.routeType || 'unknown', router: context?.routerKind || 'unknown' },
  })
}
