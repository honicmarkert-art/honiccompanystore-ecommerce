"use client"

/**
 * Buy from China product page: the regular product page layout and features (gallery, options,
 * quantity, buy buttons, save, share, reviews, sticky bar...) in China mode: a shipping card
 * (the journey, air and sea for this product) instead of local delivery, and the import shelf below.
 */
import { House, MapPin, MessageCircle, Plane, Ship, Truck } from 'lucide-react'
import { quoteFreight, isMeasured, type FreightSettings } from '@/lib/import-freight'
import { ProductDetailClient } from '@/app/products/[id]/_components/product-detail-client'
import type { ProductDetail } from '@/app/products/[id]/_components/utils'
import { ProductShelf, type ShelfItem } from '@/components/product/product-shelf'

const tsh = (n: number) => `TSh ${Math.round(n).toLocaleString('en-US')}`
type Size = { weightKg: number | null; lengthCm: number | null; widthCm: number | null; heightCm: number | null }
export type RelatedItem = { id: number; name: string; price: number; originalPrice: number | null; image: string | null; sameCategory: boolean; sold: number }

/** Shipping from China for this product: the journey, air and sea side by side, how the price is set. */
function ShippingCard({ quantity, size, settings, askLink }: { quantity: number; size: Size; settings: FreightSettings | null; askLink: string }) {
  const item = { quantity: Math.max(1, quantity), ...size }
  const known = !!settings && isMeasured(item)
  const air = known ? quoteFreight([item], 'air', settings!) : null
  const sea = known ? quoteFreight([item], 'sea', settings!) : null

  const stop = (icon: React.ReactNode, label: string) => (
    <li className="flex w-16 shrink-0 flex-col items-center gap-1 text-center">
      <span className="grid h-8 w-8 place-items-center rounded-full bg-white text-red-600 shadow-sm ring-1 ring-red-100 dark:bg-neutral-900 dark:text-red-300 dark:ring-red-900/50">{icon}</span>
      <span className="text-[10.5px] font-semibold leading-tight text-neutral-700 dark:text-neutral-300">{label}</span>
    </li>
  )
  const leg = (icon: React.ReactNode) => (
    <li aria-hidden className="relative -mt-5 h-0 flex-1 border-t-2 border-dashed border-red-300 dark:border-red-800">
      <span className="absolute left-1/2 top-1/2 grid h-6 w-6 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-red-600 text-white">{icon}</span>
    </li>
  )
  const tile = (mode: 'air' | 'sea', tag: string) => {
    const isAir = mode === 'air'
    const q = isAir ? air : sea
    const days = settings ? (isAir ? settings.air : settings.sea) : null
    const from = settings ? (isAir ? `from $${settings.air.tiers[0]?.usd} / kg` : `from $${settings.sea.tiers[0]?.usd} / CBM`) : ''
    return (
      <div className={`relative flex flex-col rounded-2xl p-3 ring-1 ${isAir ? 'bg-red-50/70 ring-red-200 dark:bg-red-950/30 dark:ring-red-900/60' : 'bg-sky-50/70 ring-sky-200 dark:bg-sky-950/30 dark:ring-sky-900/60'}`}>
        <span className={`absolute right-2 top-2 rounded-full px-1.5 py-0.5 text-[9.5px] font-bold uppercase tracking-wide text-white ${isAir ? 'bg-red-600' : 'bg-sky-600'}`}>{tag}</span>
        <span className={`grid h-8 w-8 place-items-center rounded-xl text-white ${isAir ? 'bg-red-600' : 'bg-sky-600'}`}>{isAir ? <Plane className="h-4 w-4" /> : <Ship className="h-4 w-4" />}</span>
        <b className="mt-2 text-sm">{isAir ? 'By air' : 'By sea'}</b>
        {days && <span className="text-[11.5px] text-neutral-600 dark:text-neutral-400">{days.daysMin}–{days.daysMax} days</span>}
        <b className="mt-1.5 text-[13.5px] tabular-nums text-neutral-950 dark:text-white">{q ? tsh(q.tzs) : from}</b>
      </div>
    )
  }

  return (
    <section aria-label="Shipping from China" className="mt-4 overflow-hidden rounded-3xl bg-white ring-1 ring-red-100 dark:bg-neutral-900 dark:ring-red-900/40">
      <div className="bg-gradient-to-br from-red-50 via-orange-50 to-white px-4 pb-3.5 pt-3 dark:from-red-950/40 dark:via-orange-950/20 dark:to-neutral-900">
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm font-black">Shipping from China</p>
          <span className="rounded-full bg-white/80 px-2 py-0.5 text-[10.5px] font-semibold text-red-700 ring-1 ring-red-100 dark:bg-neutral-900/60 dark:text-red-300 dark:ring-red-900/50">You choose at checkout</span>
        </div>
        <ol className="mt-3 flex items-center" aria-label="The journey: China, Dar es Salaam, you">
          {stop(<MapPin className="h-4 w-4" />, 'China')}
          {leg(<Plane className="h-3 w-3" />)}
          {stop(<MapPin className="h-4 w-4" />, 'Dar es Salaam')}
          {leg(<Truck className="h-3 w-3" />)}
          {stop(<House className="h-4 w-4" />, 'You')}
        </ol>
      </div>
      <div className="p-3">
        {!settings ? (
          <p className="px-1 text-sm text-neutral-600 dark:text-neutral-400">Shipping prices are being updated. Ask us for the price.</p>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-2">
              {tile('air', 'Faster')}
              {tile('sea', 'Big items')}
            </div>
            {known ? (
              <p className="mt-2 px-1 text-xs text-neutral-500">Shipping for {item.quantity} {item.quantity === 1 ? 'piece' : 'pieces'}.</p>
            ) : (
              <>
                <p className="mt-2.5 px-1 text-[12.5px] leading-relaxed text-neutral-600 dark:text-neutral-400">
                  We weigh this item at our warehouse and send you the shipping price; you pay it when it arrives.
                </p>
                <a href={askLink} target="_blank" rel="noopener noreferrer" className="mt-2.5 flex items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-emerald-700">
                  <MessageCircle className="h-4 w-4" /> Ask the shipping price first
                </a>
              </>
            )}
          </>
        )}
        <p className="mt-2.5 border-t border-neutral-100 px-1 pt-2 text-[11.5px] text-neutral-500 dark:border-neutral-800">Delivery inside Tanzania is added at checkout, as for other items.</p>
      </div>
    </section>
  )
}

function ImportShelf({ related }: { related: RelatedItem[] }) {
  if (!related.length) return null
  const items: ShelfItem[] = related.map((r) => ({
    id: r.id,
    name: r.name,
    price: r.price,
    originalPrice: r.originalPrice,
    image: r.image,
    href: `/buy-from-china/${r.id}`,
    groups: [r.sameCategory ? 'Similar' : null, r.price < 10000 ? 'Under TSh 10,000' : null].filter(Boolean) as string[],
  }))
  return <ProductShelf title="More from Buy from China" items={items} formatPrice={tsh} seeAllHref="/buy-from-china#catalogue" accent="red" fit="cover" />
}

export function ChinaProduct({ product, size, settings, related, askLink }: { product: ProductDetail; size: Size; settings: FreightSettings | null; related: RelatedItem[]; askLink: string }) {
  return (
    <ProductDetailClient
      key={product.id}
      initialProduct={product}
      china={{
        shipping: (quantity) => <ShippingCard quantity={quantity} size={size} settings={settings} askLink={askLink} />,
        related: <ImportShelf related={related} />,
      }}
    />
  )
}
