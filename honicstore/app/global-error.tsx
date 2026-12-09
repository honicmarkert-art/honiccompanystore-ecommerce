'use client'

/** Last-resort screen when the whole page shell (layout) crashes. Reports the error and offers a reload. */
import { useEffect } from 'react'
import { reportError } from '@/lib/error-report'

export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  useEffect(() => {
    void reportError(error, { tags: { source: 'global_error' } })
  }, [error])

  return (
    <html lang="en">
      <body style={{ margin: 0, minHeight: '100vh', display: 'grid', placeItems: 'center', fontFamily: 'system-ui, sans-serif', background: '#fafafa', color: '#171717', padding: 16 }}>
        <div style={{ maxWidth: 420, textAlign: 'center' }}>
          <h1 style={{ fontSize: 22, margin: '0 0 8px' }}>Honic Market didn&apos;t load</h1>
          <p style={{ margin: '0 0 20px', color: '#525252', lineHeight: 1.5 }}>It&apos;s on our side, not yours. Please reload the page; if it keeps happening, try again in a few minutes.</p>
          <button onClick={() => window.location.reload()} style={{ background: '#ea580c', color: '#fff', border: 0, borderRadius: 999, padding: '12px 22px', fontWeight: 700, fontSize: 15, cursor: 'pointer' }}>Reload</button>
          {error.digest ? <p style={{ marginTop: 16, fontSize: 12, color: '#a3a3a3' }}>Error reference: {error.digest}</p> : null}
        </div>
      </body>
    </html>
  )
}
