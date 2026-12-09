import { reportError } from '@/lib/error-report'

// Browser errors that no page caught (see lib/error-report.ts: errors only, no personal data, live site only)
window.addEventListener('error', (e) => {
  if (e.error) void reportError(e.error, { tags: { source: 'window.onerror' } })
})
window.addEventListener('unhandledrejection', (e) => {
  void reportError(e.reason, { tags: { source: 'unhandledrejection' } })
})
