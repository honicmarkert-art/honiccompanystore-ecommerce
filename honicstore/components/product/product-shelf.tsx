'use client'

/**
 * "More products" shelf for the product pages: group chips (Similar, Same category, …), then on phones a
 * two-row grid that scrolls sideways (snap), with "See all as grid" to open every item as a normal grid.
 * Tablets and computers get a normal grid with "Show more".
 */
import { useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { ChevronDown, ChevronRight, LayoutGrid, MoveHorizontal } from 'lucide-react'
import { productCardImg } from '@/lib/image-optimize'

export type ShelfItem = {
  id: number
  name: string
  price: number
  originalPrice?: number | null
  image?: string | null
  href: string
  /** groups this item belongs to, e.g. ['Similar'] */
  groups: string[]
  /** small line under the price (rating, sold …) */
  meta?: React.ReactNode
}

const PAGE = 12

export function ProductShelf({
  title, items, formatPrice, seeAllHref, accent = 'orange', fit = 'contain', loading = false,
}: {
  title: string
  items: ShelfItem[]
  formatPrice: (n: number) => string
  seeAllHref?: string
  accent?: 'orange' | 'red'
  fit?: 'contain' | 'cover'
  loading?: boolean
}) {
  // groups in first-seen order, only those with 2+ items; "All" first when there is more than one group
  const groups = useMemo(() => {
    const count = new Map<string, number>()
    for (const it of items) for (const g of it.groups) count.set(g, (count.get(g) || 0) + 1)
    const real = [...count.entries()].filter(([, n]) => n >= 2).map(([g]) => g)
    return real.length > 1 || (real.length === 1 && count.get(real[0])! < items.length) ? ['All', ...real] : []
  }, [items])
  const [group, setGroup] = useState('All')
  const [grid, setGrid] = useState(false) // phones: sideways rows -> full grid
  const [shown, setShown] = useState(PAGE) // tablets/computers (and the phone grid)
  const rowRef = useRef<HTMLDivElement>(null)

  const list = group === 'All' ? items : items.filter((i) => i.groups.includes(group))
  const chipOn = accent === 'red' ? 'bg-red-600 text-white ring-red-600' : 'bg-neutral-950 text-white ring-neutral-950 dark:bg-white dark:text-neutral-950 dark:ring-white'
  const priceColor = accent === 'red' ? 'text-red-600 dark:text-red-400' : 'text-orange-600'

  if (!loading && items.length === 0) return null

  const card = (p: ShelfItem) => {
    const orig = Number(p.originalPrice || 0)
    const off = orig > p.price ? Math.round((1 - p.price / orig) * 100) : 0
    const img = p.image ? productCardImg(p.image) : '/placeholder.svg'
    return (
      <Link
        key={p.id}
        href={p.href}
        className="group flex snap-start flex-col overflow-hidden rounded-2xl bg-white ring-1 ring-neutral-200 transition hover:ring-orange-400 dark:bg-neutral-900 dark:ring-neutral-800"
      >
        <span className="relative block aspect-square overflow-hidden bg-white">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={img} alt="" loading="lazy" decoding="async" className={`absolute inset-0 h-full w-full transition duration-300 group-hover:scale-[1.04] ${fit === 'cover' ? 'object-cover' : 'object-contain p-2.5'}`} />
          {off > 0 && <span className="absolute left-1.5 top-1.5 rounded-md bg-rose-600 px-1.5 py-0.5 text-[10px] font-bold text-white">-{off}%</span>}
        </span>
        <span className="flex flex-1 flex-col gap-0.5 border-t border-neutral-100 p-2 dark:border-neutral-800 sm:p-2.5">
          <span className="line-clamp-2 text-[12.5px] leading-snug text-neutral-800 dark:text-neutral-200">{p.name}</span>
          <span className="mt-auto flex flex-wrap items-baseline gap-x-1.5">
            <b className={`text-[13.5px] font-black tabular-nums ${priceColor}`}>{formatPrice(p.price)}</b>
            {off > 0 && <s className="text-[10.5px] text-neutral-400">{formatPrice(orig)}</s>}
          </span>
          {p.meta}
        </span>
      </Link>
    )
  }

  const skeleton = Array.from({ length: 6 }).map((_, i) => <div key={i} className="aspect-[3/4] animate-pulse rounded-2xl bg-neutral-100 dark:bg-neutral-900" />)
  const more = list.length > shown

  return (
    <section className="mt-10" aria-label={title}>
      <div className="mb-3 flex items-end justify-between gap-3">
        <h2 className="text-lg font-black tracking-tight sm:text-2xl">{title}</h2>
        {seeAllHref && (
          <Link href={seeAllHref} className="flex shrink-0 items-center text-sm font-semibold text-orange-600 hover:underline">
            See all <ChevronRight className="h-4 w-4" />
          </Link>
        )}
      </div>

      {groups.length > 0 && (
        <div role="tablist" aria-label={`${title}: groups`} className="-mx-4 mb-3 flex gap-2 overflow-x-auto px-4 pb-0.5 [scrollbar-width:none] sm:mx-0 sm:px-0 [&::-webkit-scrollbar]:hidden">
          {groups.map((g) => {
            const n = g === 'All' ? items.length : items.filter((i) => i.groups.includes(g)).length
            const on = g === group
            return (
              <button
                key={g}
                role="tab"
                aria-selected={on}
                onClick={() => { setGroup(g); setShown(PAGE); rowRef.current?.scrollTo({ left: 0 }) }}
                className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-bold ring-1 transition ${on ? chipOn : 'bg-white text-neutral-700 ring-neutral-200 hover:ring-neutral-400 dark:bg-neutral-900 dark:text-neutral-200 dark:ring-neutral-700'}`}
              >
                {g} <span className={on ? 'opacity-70' : 'text-neutral-400'}>{n}</span>
              </button>
            )
          })}
        </div>
      )}

      {/* phones: two rows that scroll sideways; sm+: normal grid */}
      {!grid && (
        <div
          ref={rowRef}
          className="-mx-4 grid snap-x snap-mandatory auto-cols-[40%] grid-flow-col grid-rows-2 gap-2.5 overflow-x-auto scroll-px-4 px-4 pb-2 [scrollbar-width:none] min-[480px]:auto-cols-[30%] sm:hidden [&::-webkit-scrollbar]:hidden"
        >
          {loading ? skeleton : list.map(card)}
        </div>
      )}
      <div className={`${grid ? 'grid' : 'hidden'} grid-cols-2 gap-2.5 sm:grid sm:grid-cols-3 sm:gap-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6`}>
        {loading ? skeleton : list.slice(0, shown).map(card)}
      </div>

      {!loading && (
        <div className="mt-3 flex items-center justify-center gap-2">
          {!grid && list.length > 4 && (
            <span className="flex items-center gap-1 text-[11px] font-medium text-neutral-400 sm:hidden"><MoveHorizontal className="h-3.5 w-3.5" /> Swipe</span>
          )}
          {!grid && list.length > 4 && (
            <button onClick={() => { setGrid(true); setShown(PAGE) }} className="flex items-center gap-1.5 rounded-full border border-neutral-300 px-4 py-2 text-xs font-semibold hover:border-orange-500 hover:text-orange-600 dark:border-neutral-700 sm:hidden">
              <LayoutGrid className="h-3.5 w-3.5" /> See all {list.length} as grid
            </button>
          )}
          {more && (
            <button onClick={() => setShown((n) => n + PAGE)} className={`${grid ? 'flex' : 'hidden sm:flex'} items-center gap-1.5 rounded-full border border-neutral-300 px-6 py-2.5 text-sm font-semibold hover:border-orange-500 hover:text-orange-600 dark:border-neutral-700`}>
              Show more <ChevronDown className="h-4 w-4" />
            </button>
          )}
        </div>
      )}
    </section>
  )
}
