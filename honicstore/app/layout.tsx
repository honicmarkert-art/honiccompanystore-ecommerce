import type { Metadata } from 'next'
import { GeistSans } from 'geist/font/sans'
import { GeistMono } from 'geist/font/mono'
import './globals.css'
import { ThemeProvider } from '@/components/theme-provider'
import { WebThemeProvider } from '@/contexts/theme-context'
import { CompanyProvider } from '@/components/company-provider'
import { PublicCompanyProvider } from '@/contexts/public-company-context'
import { AuthProviderWrapper } from '@/components/auth-provider-wrapper'
import { GlobalAuthModalProvider } from '@/contexts/global-auth-modal'
import { CurrencyProvider } from '@/contexts/currency-context'
import { LanguageProvider } from '@/contexts/language-context'
import { NextIntlProvider } from '@/components/next-intl-provider'
import { SharedDataCacheProvider } from '@/contexts/shared-data-cache'
import { OptimizedPageWrapper, ScrollRestoration } from '@/components/optimized-page-transition'
import { Toaster } from '@/components/ui/toaster'
import { MobileTabBar } from '@/components/mobile-tab-bar'
import { PromoBar, PromoPopup } from '@/components/promo/promo-ads'
import { RouteProgress } from '@/components/route-progress'
import { LensRoot } from '@/components/image-search/lens'
import { HydrationFix } from '@/components/hydration-fix'
import { SWRProvider } from '@/components/swr-provider'
import { ChunkErrorHandler } from '@/components/chunk-error-handler'
import { SpeedInsights } from '@vercel/speed-insights/next'
import { Analytics } from '@vercel/analytics/react'

export const metadata: Metadata = {
  // Resolves relative URLs in page metadata (canonical links, Open Graph images)
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || process.env.NEXT_PUBLIC_APP_URL || process.env.NEXT_PUBLIC_WEBSITE_URL || 'https://www.honiccompanystore.com'),
  title: 'Honic Company Store - Online Shopping in Tanzania',
  description: 'Shop electronics, home devices, school items and more from Honic and trusted sellers across Tanzania. Pay with mobile money.',
  generator: 'Next.js',
  keywords: 'online shopping, Tanzania, marketplace, electronics, electronic components, home devices, school items, mobile money',
  authors: [{ name: 'Honic Company Store' }],
  icons: {
    icon: [
      { url: '/favicon.ico' },
      { url: '/favicon-16x16.png', sizes: '16x16', type: 'image/png' },
      { url: '/favicon-32x32.png', sizes: '32x32', type: 'image/png' },
    ],
    apple: [
      { url: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' },
    ],
    other: [
      { rel: 'android-chrome', url: '/android-chrome-192x192.png', sizes: '192x192', type: 'image/png' },
      { rel: 'android-chrome', url: '/android-chrome-512x512.png', sizes: '512x512', type: 'image/png' },
    ],
  },
  manifest: '/site.webmanifest',
  openGraph: {
    title: 'Honic Company Store - Online Shopping in Tanzania',
    description: 'Shop electronics, home devices, school items and more from Honic and trusted sellers across Tanzania.',
    type: 'website',
    locale: 'en_US',
    url: process.env.NEXT_PUBLIC_SITE_URL || process.env.NEXT_PUBLIC_APP_URL || process.env.NEXT_PUBLIC_WEBSITE_URL || 'https://www.honiccompanystore.com',
    siteName: 'Honic Company Store',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Honic Company Store - Online Shopping in Tanzania',
    description: 'Shop from Honic and trusted sellers across Tanzania.',
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
    },
  },
  // Meta Business Suite → Domains (must be in static <head>, not client-only)
  other: {
    'facebook-domain-verification': 'mbqeojnmxlastg6og11vk9qwws4i3f',
  },
}

export const viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* Favicon - Multiple sizes for better browser support */}
        <link rel="icon" type="image/x-icon" href="/favicon.ico" />
        <link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png" />
        <link rel="icon" type="image/png" sizes="16x16" href="/favicon-16x16.png" />
        <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png" />
        <link rel="manifest" href="/site.webmanifest" />
        {process.env.NEXT_PUBLIC_SUPABASE_URL && (
          <>
            <link rel="preconnect" href={process.env.NEXT_PUBLIC_SUPABASE_URL} crossOrigin="anonymous" />
            <link rel="dns-prefetch" href={process.env.NEXT_PUBLIC_SUPABASE_URL} />
          </>
        )}
        {/* Payment provider is only needed at checkout: DNS lookup only, no early connection on every page */}
        <link rel="dns-prefetch" href="https://api.snippe.sh" />
        <link rel="preconnect" href="https://fonts.googleapis.com" crossOrigin="anonymous" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        
        {/* Preload critical fonts */}
        <link 
          rel="preload" 
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap" 
          as="style" 
        />
        <link 
          rel="stylesheet" 
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap" 
        />
        
        {/* Meta tags for performance */}
        <meta name="theme-color" content="#f97316" />
        <meta name="mobile-web-app-capable" content="yes" />
        
        {/* Hydration fix script - runs before React hydration */}
        <script
          dangerouslySetInnerHTML={{
            __html: `
              // Remove browser extension attributes before React hydration
              (function() {
                const extensionAttributes = [
                  'bis_skin_checked',
                  'data-bis_skin_checked',
                  'data-bis_skin',
                  'data-bis',
                  'data-adblock',
                  'data-adblocker',
                  'data-extension',
                  'data-browser-extension',
                  'data-ublock',
                  'data-ghostery',
                  'data-adguard',
                  'data-privacy-badger'
                ];
                
                function removeExtensionAttributes() {
                  extensionAttributes.forEach(attr => {
                    const elements = document.querySelectorAll('[' + attr + ']');
                    elements.forEach(element => {
                      element.removeAttribute(attr);
                    });
                  });
                }
                
                // Run immediately
                removeExtensionAttributes();
                
                // Run when DOM is ready
                if (document.readyState === 'loading') {
                  document.addEventListener('DOMContentLoaded', removeExtensionAttributes);
                } else {
                  removeExtensionAttributes();
                }
                
                // No timer: the observer below catches attributes added later. (A 10 ms timer scanned the
                // whole page ~1,200 times a second on every visit and slowed phones down.)
                
                // Also run on any DOM mutations
                if (typeof MutationObserver !== 'undefined') {
                  function startObserver() {
                    try {
                      if (!document.body) return false
                      const observer = new MutationObserver(function(mutations) {
                        mutations.forEach(function(mutation) {
                          if (mutation.type === 'attributes') {
                            extensionAttributes.forEach(attr => {
                              if ((mutation.target && mutation.target.hasAttribute) && mutation.target.hasAttribute(attr)) {
                                mutation.target.removeAttribute(attr);
                              }
                            });
                          }
                        });
                      });
                      observer.observe(document.body, {
                        attributes: true,
                        subtree: true,
                        attributeFilter: extensionAttributes
                      });
                      return true
                    } catch {}
                    return false
                  }
                  
                  if (document.readyState === 'loading') {
                    document.addEventListener('DOMContentLoaded', () => { startObserver() })
                  } else if (!startObserver()) {
                    // Retry shortly if body not ready yet
                    const obsInterval = setInterval(() => {
                      if (startObserver()) clearInterval(obsInterval)
                    }, 50)
                  }
                }
              })();
            `,
          }}
        />
        <meta name="apple-mobile-web-app-status-bar-style" content="default" />
        <meta name="format-detection" content="telephone=no" />
        
        {/* Resource hints for better performance */}
        <link rel="prefetch" href="/products" />
        <link rel="prefetch" href="/cart" />
      </head>
      <body suppressHydrationWarning>
        <ThemeProvider
          attribute="class"
          defaultTheme="system"
          enableSystem
          disableTransitionOnChange
        >
          <WebThemeProvider>
          <SharedDataCacheProvider>
            <SWRProvider>
              <AuthProviderWrapper>
                <GlobalAuthModalProvider>
                  <CurrencyProvider>
                    <LanguageProvider>
                      <NextIntlProvider>
                      <CompanyProvider>
                        <PublicCompanyProvider>
                        <ScrollRestoration />
                        <PromoBar />
                        <OptimizedPageWrapper>
                          {children}
                        </OptimizedPageWrapper>
                        <PromoPopup />
                        <MobileTabBar />
                        <RouteProgress />
                        <LensRoot />
                        <HydrationFix />
                        <ChunkErrorHandler />
                        <div suppressHydrationWarning>
                        <Toaster />
                        </div>
                        </PublicCompanyProvider>
                      </CompanyProvider>
                      </NextIntlProvider>
                    </LanguageProvider>
                  </CurrencyProvider>
                </GlobalAuthModalProvider>
              </AuthProviderWrapper>
            </SWRProvider>
          </SharedDataCacheProvider>
          </WebThemeProvider>
        </ThemeProvider>
        <SpeedInsights />
        <Analytics />
      </body>
    </html>
  )
}
