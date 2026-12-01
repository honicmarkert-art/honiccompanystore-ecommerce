"use client"

/**
 * Shop ads from Admin -> Ads & banners: pop-up, announcement bar, in-feed cards and banners.
 * One shared request per page load. Each ad can carry a button text and a coupon code (Copy button).
 * Views and taps are counted (/api/promo-ads/track). Never shown during checkout or sign-in.
 */
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Copy, Megaphone, X } from 'lucide-react'

export type PromoAd = {
  id: number; title: string; description: string | null; media_url: string | null; media_type: string | null
  link_url: string | null; placement: 'popup' | 'top_bar' | 'feed' | 'hero' | 'china'; cta_label: string | null; coupon_code: string | null
}

let cache: Promise<PromoAd[]> | null = null
const load = () => (cache ||= fetch('/api/promo-ads').then((r) => (r.ok ? r.json() : { ads: [] })).then((d) => (d.ads || []) as PromoAd[]).catch(() => []))
export function usePromoAds(placement: PromoAd['placement']) {
  const [ads, setAds] = useState<PromoAd[]>([])
  useEffect(() => { let on = true; load().then((all) => { if (on) setAds(all.filter((a) => a.placement === placement)) }); return () => { on = false } }, [placement])
  return ads
}
const seen = new Set<number>()
export const track = (id: number, kind: 'view' | 'click') => {
  if (kind === 'view') { if (seen.has(id)) return; seen.add(id) }
  try { navigator.sendBeacon?.('/api/promo-ads/track', new Blob([JSON.stringify({ id, kind })], { type: 'application/json' })) || fetch('/api/promo-ads/track', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, kind }), keepalive: true }) } catch { /* counting must never break the page */ }
}
const HIDDEN = /^\/(checkout|auth|supplier|winga|orders\/|account\/settings)/
const store = { get: (k: string) => { try { return localStorage.getItem(k) } catch { return null } }, set: (k: string, v: string) => { try { localStorage.setItem(k, v) } catch { /* private mode */ } } }

function AdLink({ ad, className, children, onClick }: { ad: PromoAd; className?: string; children: React.ReactNode; onClick?: () => void }) {
  const go = () => { track(ad.id, 'click'); onClick?.() }
  const href = ad.link_url || '/products'
  return href.startsWith('/')
    ? <Link href={href} className={className} onClick={go}>{children}</Link>
    : <a href={href} target="_blank" rel="noopener noreferrer sponsored" className={className} onClick={go}>{children}</a>
}

function CouponChip({ code, dark }: { code: string; dark?: boolean }) {
  const [done, setDone] = useState(false)
  return (
    <button type="button" onClick={(e) => { e.preventDefault(); e.stopPropagation(); navigator.clipboard?.writeText(code).then(() => { setDone(true); setTimeout(() => setDone(false), 1500) }, () => null) }}
      className={`inline-flex items-center gap-1.5 rounded-lg border-2 border-dashed px-2.5 py-1 font-mono text-xs font-black tracking-wider ${dark ? 'border-white/70 text-white' : 'border-orange-400 bg-orange-50 text-orange-700'}`}
      aria-label={`Copy code ${code}`}>
      {code} <Copy className="h-3.5 w-3.5" /><span className="sr-only">{done ? 'copied' : ''}</span>{done && <span className="font-sans font-bold">✓</span>}
    </button>
  )
}

/** Slim bar at the very top; rotates when there are several; can be closed for the visit. */
export function PromoBar() {
  const path = usePathname() || ''
  const ads = usePromoAds('top_bar')
  const [i, setI] = useState(0)
  const [closed, setClosed] = useState(false)
  useEffect(() => { if (ads.length < 2) return; const t = setInterval(() => setI((x) => (x + 1) % ads.length), 5000); return () => clearInterval(t) }, [ads.length])
  const ad = ads[i % Math.max(1, ads.length)]
  useEffect(() => { if (ad) track(ad.id, 'view') }, [ad])
  if (!ad || closed || HIDDEN.test(path)) return null
  return (
    <div className="relative bg-gradient-to-r from-[#c8102e] via-orange-600 to-amber-500 text-white" role="region" aria-label="Offers">
      <div className="mx-auto flex max-w-7xl items-center justify-center gap-3 px-10 py-2 text-center text-[13px] font-semibold sm:text-sm">
        <Megaphone className="hidden h-4 w-4 shrink-0 sm:block" />
        <AdLink ad={ad} className="truncate hover:underline">{ad.title}{ad.description ? <span className="font-normal opacity-90"> · {ad.description}</span> : null}</AdLink>
        {ad.coupon_code && <CouponChip code={ad.coupon_code} dark />}
      </div>
      <button type="button" onClick={() => setClosed(true)} aria-label="Close offers bar" className="absolute right-2 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-full hover:bg-white/15"><X className="h-4 w-4" /></button>
    </div>
  )
}

/** Pop-up: a few seconds after arriving on the home, marketplace or China pages; each ad at most every 3 days. */
export function PromoPopup() {
  const path = usePathname() || ''
  const ads = usePromoAds('popup')
  const [ad, setAd] = useState<PromoAd | null>(null)
  const allowed = path === '/' || path === '/products' || path === '/buy-from-china'
  useEffect(() => {
    if (!allowed || !ads.length) return
    const now = Date.now()
    const next = ads.find((a) => now - Number(store.get(`honic_popup_${a.id}`) || 0) > 3 * 86400_000)
    if (!next) return
    const t = setTimeout(() => { setAd(next); store.set(`honic_popup_${next.id}`, String(Date.now())); track(next.id, 'view') }, 5000)
    return () => clearTimeout(t)
  }, [ads, allowed])
  useEffect(() => {
    if (!ad) return
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setAd(null) }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [ad])
  if (!ad) return null
  return (
    <div className="fixed inset-0 z-[70] grid place-items-center bg-neutral-950/60 p-4 backdrop-blur-sm motion-safe:animate-[fadeIn_.25s_ease-out]" role="dialog" aria-modal="true" aria-label={ad.title} onClick={() => setAd(null)}>
      <div className="relative w-full max-w-sm overflow-hidden rounded-3xl bg-white shadow-2xl motion-safe:animate-[popIn_.3s_ease-out]" onClick={(e) => e.stopPropagation()}>
        <button type="button" onClick={() => setAd(null)} aria-label="Close" className="absolute right-3 top-3 z-10 grid h-9 w-9 place-items-center rounded-full bg-white/90 text-neutral-700 shadow ring-1 ring-neutral-200 hover:bg-white"><X className="h-5 w-5" /></button>
        {ad.media_url && (ad.media_type === 'video'
          ? <video src={ad.media_url} autoPlay muted loop playsInline className="aspect-square w-full bg-neutral-100 object-cover" />
          // eslint-disable-next-line @next/next/no-img-element
          : <img src={ad.media_url} alt="" className="aspect-square w-full bg-neutral-100 object-cover" />)}
        <div className="space-y-3 p-5 text-center">
          <span className="inline-block rounded-full bg-gradient-to-r from-[#c8102e] to-orange-500 px-3 py-1 text-[11px] font-black uppercase tracking-wider text-white">Ofa · Offer</span>
          <h2 className="text-xl font-black leading-tight text-neutral-950 [text-wrap:balance]">{ad.title}</h2>
          {ad.description && <p className="text-sm text-neutral-600">{ad.description}</p>}
          {ad.coupon_code && <div><CouponChip code={ad.coupon_code} /><p className="mt-1 text-[11px] text-neutral-500">Tap to copy, then paste it in your cart</p></div>}
          <AdLink ad={ad} onClick={() => setAd(null)} className="block rounded-2xl bg-gradient-to-r from-orange-500 to-[#c8102e] px-5 py-3.5 text-sm font-black text-white shadow-lg shadow-orange-500/30 hover:opacity-95">{ad.cta_label || 'Nunua sasa · Shop now'}</AdLink>
        </div>
      </div>
      <style>{'@keyframes fadeIn{from{opacity:0}to{opacity:1}}@keyframes popIn{from{opacity:0;transform:translateY(16px) scale(.96)}to{opacity:1;transform:none}}'}</style>
    </div>
  )
}

/** Card the size of a product card, for product lists. */
export function FeedAdCard({ ad }: { ad: PromoAd }) {
  useEffect(() => { track(ad.id, 'view') }, [ad.id])
  return (
    <AdLink ad={ad} className="group relative flex h-full flex-col overflow-hidden rounded-2xl bg-gradient-to-br from-[#c8102e] via-orange-600 to-amber-500 p-[2px] shadow-sm hover:shadow-lg">
      <span className="flex h-full flex-col overflow-hidden rounded-[14px] bg-white">
        <span className="relative block aspect-square overflow-hidden bg-orange-50">
          {ad.media_url
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={ad.media_url} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover transition duration-500 group-hover:scale-105" />
            : <span className="absolute inset-0 grid place-items-center text-4xl">🎁</span>}
          <span className="absolute left-2 top-2 rounded-md bg-[#c8102e] px-1.5 py-0.5 text-[10px] font-black uppercase tracking-wider text-white">Ofa</span>
        </span>
        <span className="flex flex-1 flex-col gap-1.5 p-2.5 sm:p-3">
          <span className="line-clamp-2 text-[13px] font-black leading-snug text-neutral-900">{ad.title}</span>
          {ad.description && <span className="line-clamp-2 text-[11px] text-neutral-600">{ad.description}</span>}
          {ad.coupon_code && <span><CouponChip code={ad.coupon_code} /></span>}
          <span className="mt-auto block rounded-xl bg-gradient-to-r from-orange-500 to-[#c8102e] py-2 text-center text-xs font-black text-white">{ad.cta_label || 'Angalia · See offer'}</span>
        </span>
      </span>
    </AdLink>
  )
}

/** Wide banner (home page / China page). Several rotate. */
export function PromoBanner({ placement }: { placement: 'hero' | 'china' }) {
  const ads = usePromoAds(placement)
  const [i, setI] = useState(0)
  useEffect(() => { if (ads.length < 2) return; const t = setInterval(() => setI((x) => (x + 1) % ads.length), 6000); return () => clearInterval(t) }, [ads.length])
  const ad = ads[i % Math.max(1, ads.length)]
  useEffect(() => { if (ad) track(ad.id, 'view') }, [ad])
  if (!ad) return null
  return (
    <AdLink ad={ad} className="group relative block overflow-hidden rounded-3xl bg-neutral-900 text-white shadow-sm ring-1 ring-neutral-200/60">
      {ad.media_url && (ad.media_type === 'video'
        ? <video src={ad.media_url} autoPlay muted loop playsInline className="aspect-[16/7] w-full object-cover opacity-90 sm:aspect-[16/5]" />
        // eslint-disable-next-line @next/next/no-img-element
        : <img src={ad.media_url} alt="" className="aspect-[16/7] w-full object-cover opacity-90 transition duration-700 group-hover:scale-[1.02] sm:aspect-[16/5]" />)}
      <span className="absolute inset-0 bg-gradient-to-r from-black/70 via-black/30 to-transparent" aria-hidden />
      <span className="absolute inset-y-0 left-0 flex max-w-[70%] flex-col justify-center gap-2 p-5 sm:p-8">
        <span className="w-fit rounded-full bg-gradient-to-r from-[#c8102e] to-orange-500 px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wider">Ofa · Offer</span>
        <span className="text-lg font-black leading-tight sm:text-3xl [text-wrap:balance]">{ad.title}</span>
        {ad.description && <span className="hidden text-sm text-white/85 sm:block">{ad.description}</span>}
        <span className="flex flex-wrap items-center gap-2">
          <span className="rounded-full bg-white px-4 py-2 text-xs font-black text-neutral-900 sm:text-sm">{ad.cta_label || 'Nunua sasa · Shop now'}</span>
          {ad.coupon_code && <CouponChip code={ad.coupon_code} dark />}
        </span>
      </span>
      {ads.length > 1 && <span className="absolute bottom-3 right-4 flex gap-1.5" aria-hidden>{ads.map((a, k) => <span key={a.id} className={`h-1.5 rounded-full ${k === i % ads.length ? 'w-5 bg-white' : 'w-1.5 bg-white/50'}`} />)}</span>}
    </AdLink>
  )
}
