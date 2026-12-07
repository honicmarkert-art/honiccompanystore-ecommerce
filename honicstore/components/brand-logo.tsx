'use client'

import Link from 'next/link'
import { usePublicCompanyContextOptional } from '@/contexts/public-company-context'

/**
 * Brand logo used in every header (Marketplace, product page, home).
 * - If the admin uploaded a real logo (company settings), that image is used.
 * - Otherwise: the Honic Market mark (/brand/honic-mark.png) with "Honic" over "Market", as in the logo.
 */

type Size = 'sm' | 'md' | 'lg'
const MARK: Record<Size, string> = { sm: 'h-8 w-8', md: 'h-9 w-9', lg: 'h-11 w-11' }
const WORD: Record<Size, string> = { sm: 'text-base', md: 'text-lg', lg: 'text-2xl' }
const TAG: Record<Size, string> = { sm: 'text-[12px]', md: 'text-[13px]', lg: 'text-base' }

const isRealLogo = (src?: string | null) =>
  !!src && /^(https?:\/\/|\/)/.test(src) && !/placeholder|android-chrome/i.test(src)

export function BrandMark({ className = 'h-9 w-9' }: { className?: string }) {
  // The Honic Market mark (shopping bag "H" with a rising arrow), transparent PNG, 159x132
  // eslint-disable-next-line @next/next/no-img-element
  return <img src="/brand/honic-mark.png" alt="" width={159} height={132} className={`${className} object-contain`} draggable={false} />
}

function Wordmark({ name, className = '' }: { name: string; className?: string }) {
  return <span className={className}>{name}</span>
}

export function BrandLogo({
  size = 'md',
  showText = true,
  tagline = true,
  href = '/',
  className = '',
  textClassName = '',
  stacked = false,
}: {
  size?: Size
  showText?: boolean
  tagline?: boolean
  href?: string | null
  className?: string
  /** e.g. 'hidden sm:block' to hide the wordmark on small screens */
  textClassName?: string
  /** small screens: the mark with a small "Honic" under it (no room for the name beside it) */
  stacked?: boolean
}) {
  // Optional: the logo is also shown in the sign-in window, which sits outside the company providers
  const company = usePublicCompanyContextOptional()
  const companyName = company?.companyName || 'Honic'
  const companyLogo = company?.companyLogo || ''
  const name = (companyName || 'Honic').replace(/\s+(company\s+)?(limited|ltd|store|market)\.?$/i, '').trim() || 'Honic'

  const inner = stacked ? (
    <span className={`flex shrink-0 flex-col items-center ${className}`}>
      {isRealLogo(companyLogo) ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={companyLogo} alt="" className="h-7 w-7 rounded-lg object-contain" />
      ) : (
        // the H sits left in the picture (arrow on the right): nudge it over the middle of the name
        <BrandMark className="h-7 w-7 translate-x-[3px]" />
      )}
      <span className="mt-0.5 text-[11px] font-extrabold italic leading-none tracking-[-0.01em] text-neutral-900 antialiased dark:text-white">{name}</span>
    </span>
  ) : (
    <span className={`flex shrink-0 items-center gap-2 ${className}`}>
      {isRealLogo(companyLogo) ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={companyLogo} alt="" className={`${MARK[size]} rounded-xl object-contain`} />
      ) : (
        <BrandMark className={MARK[size]} />
      )}
      {showText && (
        <span className={`flex flex-col leading-none ${textClassName}`}>
          <Wordmark name={name} className={`${WORD[size]} font-extrabold italic leading-[0.95] tracking-[-0.01em] text-neutral-900 antialiased dark:text-white`} />
          {tagline && (
            <span className={`${TAG[size]} font-normal leading-none tracking-[-0.005em] antialiased text-neutral-700 dark:text-neutral-300`}>Market</span>
          )}
        </span>
      )}
    </span>
  )

  return href ? (
    <Link href={href} aria-label={`${name} home`} className="rounded-xl focus-visible:outline-offset-4">
      {inner}
    </Link>
  ) : inner
}
