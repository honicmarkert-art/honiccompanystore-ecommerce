'use client'

/**
 * "Delivery to …" on the product page: the shopper picks their region (and district) and sees the
 * fee and time for this item, using the same calculator as checkout and the order API
 * (lib/shipping-pricing). The choice is remembered on this device.
 */
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { ChevronDown, MapPin, Store, Truck } from 'lucide-react'
import { calculateShippingFee, freeDeliveryThreshold, largestSize } from '@/lib/shipping-pricing'
import { TANZANIA_REGIONS, DISTRICTS_BY_REGION } from '@/lib/tanzania-address'

const KEY = 'honic_delivery_area'

export function DeliveryEstimate({ price, quantity, shippingSize, freeDelivery, formatPrice }: {
  price: number
  quantity: number
  shippingSize?: string | null
  freeDelivery?: boolean
  formatPrice: (n: number) => string
}) {
  const [region, setRegion] = useState('Dar es Salaam')
  const [district, setDistrict] = useState('')

  // restore the last area (after mount, so server and browser render the same first)
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) || 'null')
      if (saved?.region && (TANZANIA_REGIONS as readonly string[]).includes(saved.region)) {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time restore of a saved preference
        setRegion(saved.region)
        setDistrict(saved.district || '')
      }
    } catch { /* storage blocked: keep defaults */ }
  }, [])
  const save = (r: string, d: string) => {
    setRegion(r); setDistrict(d)
    try { localStorage.setItem(KEY, JSON.stringify({ region: r, district: d })) } catch { /* optional */ }
  }

  const subtotal = price * Math.max(1, quantity)
  const q = calculateShippingFee({ deliveryOption: 'shipping', region, district, subtotal, allProductsHaveFreeDelivery: !!freeDelivery, size: largestSize([shippingSize]) })
  const free = freeDeliveryThreshold()
  const districts = DISTRICTS_BY_REGION[region] || []
  const field = 'min-w-0 rounded-lg border border-neutral-200 bg-white px-2 py-1.5 text-sm outline-none focus:border-orange-500 dark:border-neutral-700 dark:bg-neutral-900'

  const note = q.sizeSurcharge > 0
    ? (q.freeReason === 'threshold' ? `Free delivery over ${formatPrice(free)} · includes ${formatPrice(q.sizeSurcharge)} large-item handling` : `Includes ${formatPrice(q.sizeSurcharge)} ${q.size === 'large' ? 'large-item' : 'bigger-item'} handling`)
    : (q.freeReason === null && subtotal < free ? `Free delivery on orders over ${formatPrice(free)}` : null)

  const desktop = (
    <div className="mt-3 hidden rounded-2xl px-4 py-3 lg:block ring-1 ring-neutral-200 dark:ring-neutral-800">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <MapPin className="h-4 w-4 shrink-0 text-orange-600" />
        <span className="font-semibold">Deliver to</span>
        <select aria-label="Region" value={region} onChange={(e) => save(e.target.value, '')} className={field}>
          {TANZANIA_REGIONS.map((r) => <option key={r} value={r}>{r}</option>)}
        </select>
        {districts.length > 1 && (
          <select aria-label="District" value={district} onChange={(e) => save(region, e.target.value)} className={field}>
            <option value="">Any district</option>
            {districts.map((d) => <option key={d} value={d}>{d}</option>)}
          </select>
        )}
      </div>
      <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        <span className="flex items-center gap-1.5">
          <Truck className="h-4 w-4 text-neutral-500" />
          <span className={q.shippingFee === 0 ? 'font-bold text-emerald-700' : 'font-bold'}>{q.shippingFee === 0 ? 'Free delivery' : formatPrice(q.shippingFee)}</span>
          {q.eta && <span className="text-neutral-500">· {q.eta}</span>}
        </span>
        <span className="flex items-center gap-1.5 text-neutral-500"><Store className="h-4 w-4" /><span className="font-semibold text-emerald-700">Free pickup</span> in Dar</span>
        <Link href="/support/shipping-info" className="-my-2 inline-block py-2 text-xs font-semibold text-orange-600 hover:underline">Details</Link>
      </p>
      {note && <p className="mt-1 pl-[22px] text-xs text-neutral-500">{note}</p>}
    </div>
  )

  // phones/tablets: compact card (pickers side by side, delivery and pickup rows, progress to free delivery)
  const pick = 'w-full min-w-0 appearance-none truncate rounded-xl border border-neutral-200 bg-neutral-50 py-2 pl-3 pr-8 text-[13px] font-semibold outline-none focus:border-orange-500 dark:border-neutral-700 dark:bg-neutral-800'
  const chev = <ChevronDown aria-hidden className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-500" />
  const showBar = q.freeReason === null && subtotal < free && free > 0
  const phone = (
    <section aria-label="Delivery" className="mt-4 overflow-hidden rounded-3xl bg-white ring-1 ring-neutral-200 dark:bg-neutral-900 dark:ring-neutral-800 lg:hidden">
      <div className="flex items-center justify-between gap-2 px-4 pt-3">
        <p className="flex items-center gap-1.5 text-sm font-black"><MapPin className="h-4 w-4 text-orange-600" /> Deliver to</p>
        <Link href="/support/shipping-info" className="-my-2 py-2 text-xs font-semibold text-orange-600">Details</Link>
      </div>
      <div className={`mt-2 grid gap-2 px-4 ${districts.length > 1 ? 'grid-cols-2' : 'grid-cols-1'}`}>
        <span className="relative min-w-0">
          <select aria-label="Region" value={region} onChange={(e) => save(e.target.value, '')} className={pick}>
            {TANZANIA_REGIONS.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
          {chev}
        </span>
        {districts.length > 1 && (
          <span className="relative min-w-0">
            <select aria-label="District" value={district} onChange={(e) => save(region, e.target.value)} className={pick}>
              <option value="">Any district</option>
              {districts.map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
            {chev}
          </span>
        )}
      </div>
      <ul className="mt-3 divide-y divide-neutral-100 border-t border-neutral-100 dark:divide-neutral-800 dark:border-neutral-800">
        <li className="flex items-center gap-3 px-4 py-2.5">
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-orange-50 text-orange-600 dark:bg-orange-500/10"><Truck className="h-4 w-4" /></span>
          <span className="min-w-0 flex-1">
            <b className="block text-[13px]">Home delivery</b>
            {q.eta && <span className="text-[11.5px] text-neutral-500">{q.eta}</span>}
          </span>
          <b className={`shrink-0 text-sm tabular-nums ${q.shippingFee === 0 ? 'text-emerald-600' : ''}`}>{q.shippingFee === 0 ? 'Free' : formatPrice(q.shippingFee)}</b>
        </li>
        <li className="flex items-center gap-3 px-4 py-2.5">
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10"><Store className="h-4 w-4" /></span>
          <span className="min-w-0 flex-1">
            <b className="block text-[13px]">Pickup</b>
            <span className="text-[11.5px] text-neutral-500">From our shop in Dar es Salaam</span>
          </span>
          <b className="shrink-0 text-sm text-emerald-600">Free</b>
        </li>
      </ul>
      {(showBar || note) && (
        <div className="border-t border-neutral-100 bg-neutral-50/70 px-4 py-2.5 dark:border-neutral-800 dark:bg-neutral-800/40">
          {showBar && (
            <span aria-hidden className="mb-1.5 block h-1.5 overflow-hidden rounded-full bg-neutral-200 dark:bg-neutral-700">
              <span className="block h-full rounded-full bg-gradient-to-r from-orange-500 to-emerald-500" style={{ width: `${Math.min(100, Math.round((subtotal / free) * 100))}%` }} />
            </span>
          )}
          {note && <p className="text-[11.5px] text-neutral-600 dark:text-neutral-400">{note}</p>}
        </div>
      )}
    </section>
  )

  return <>{phone}{desktop}</>
}
