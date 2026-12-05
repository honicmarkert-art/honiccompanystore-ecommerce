import type { Metadata } from 'next'

// Opened from the QR code inside the shop; not a page for search results
export const metadata: Metadata = {
  title: 'Order DIY components in the shop | Honic Company Store',
  description: 'Inside Honic Company Store? Pick DIY electronic components on your phone, send them to the counter, and pay by phone or at the counter.',
  robots: { index: false, follow: false },
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return children
}
