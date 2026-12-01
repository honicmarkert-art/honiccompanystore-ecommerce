'use client'

import { memo, useEffect, useRef, useState } from 'react'
import { Star } from 'lucide-react'
import { isUsableImage } from './utils'
import { ProductShelf, type ShelfItem } from '@/components/product/product-shelf'

type Item = {
  id: number
  name: string
  slug?: string
  price: number
  originalPrice?: number
  original_price?: number
  image?: string | null
  rating?: number
  sold_count?: number
  /** how it was found: Similar / Same category / More picks */
  group?: string
}

type Props = {
  productId: number
  categorySlug?: string | null
  /** used to find similar products by name and keep suggestions in a sensible price range */
  productName?: string
  price?: number
  formatPrice: (n: number) => string
}


/**
 * "You may also like" (similar name, same category, similar price) — fetched only when the section nears the viewport,
 * instead of downloading the whole catalog on page load like the old page did.
 */
function RelatedProductsImpl({ productId, categorySlug, productName, price, formatPrice }: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const [items, setItems] = useState<Item[] | null>(null)
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setVisible(true); io.disconnect() } }, { rootMargin: '400px' })
    io.observe(el)
    return () => io.disconnect()
  }, [])

  useEffect(() => {
    if (!visible) return
    let cancelled = false
    const load = async () => {
      // fast DB search (same category, most popular first); top up from the whole store if the category is small
      const get = async (params: URLSearchParams) => {
        const r = await fetch(`/api/search?${params}`)
        const d = await r.json().catch(() => null)
        // a name search with no real match returns "closest" items: skip those
        if (params.has("q") && d?.exact === false) return [] as Item[]
        return (Array.isArray(d?.products) ? d.products : []) as Item[]
      }
      try {
        // 1) similar by name (e.g. "Bambu Lab A1 …" finds Bambu filament)  2) same category  3) similar price.
        // Big-ticket items (machines) never get padded with cheap small parts.
        const expensive = (price || 0) >= 100_000
        const band = (p: Item) => !expensive || (Number(p.price) >= (price || 0) / 20 && Number(p.price) <= (price || 0) * 5)
        const seen = new Set<number>([productId])
        const add = (list: Item[], extra: Item[], group: string) => {
          for (const p of extra) if (!seen.has(p.id)) { seen.add(p.id); list.push({ ...p, group }) }
          return list
        }
        const words = (productName || '').replace(/[^\p{L}\p{N} ]/gu, ' ').split(/\s+/).filter((w) => w.length > 1).slice(0, 3).join(' ')
        let list: Item[] = []
        if (words) add(list, await get(new URLSearchParams({ q: words, limit: '12', offset: '0' })), 'Similar')
        const cat = new URLSearchParams({ limit: '24', offset: '0', sort: 'popular' })
        if (categorySlug) cat.set('category', categorySlug)
        add(list, (await get(cat)).filter(band), categorySlug ? 'Same category' : 'Popular')
        if (list.length < 6) {
          const more = new URLSearchParams({ limit: '24', offset: '0', sort: 'popular' })
          if (expensive) { more.set('minPrice', String(Math.round((price || 0) / 20))); more.set('maxPrice', String(Math.round((price || 0) * 5))) }
          list = add(list, await get(more), 'More picks')
        }
        if (!cancelled) setItems(list.slice(0, 24))
      } catch {
        if (!cancelled) setItems([])
      }
    }
    load()
    return () => { cancelled = true }
  }, [visible, categorySlug, productId, productName, price])

  const shelf: ShelfItem[] = (items || []).map((p) => {
    const orig = Number(p.original_price ?? p.originalPrice ?? 0)
    const rating = Number(p.rating || 0)
    const soldN = Number(p.sold_count || 0)
    return {
      id: p.id,
      name: p.name,
      price: Number(p.price) || 0,
      originalPrice: orig || null,
      image: isUsableImage(p.image) ? p.image : null,
      href: `/products/${p.id}-${encodeURIComponent(p.slug || p.name || 'product')}`,
      groups: p.group ? [p.group] : [],
      meta: rating > 0 || soldN > 0 ? (
        <span className="flex items-center gap-2 text-[10.5px] text-neutral-500">
          {rating > 0 && <span className="flex items-center gap-0.5"><Star className="h-3 w-3 fill-amber-400 text-amber-400" />{rating.toFixed(1)}</span>}
          {soldN > 0 && <span>{soldN} sold</span>}
        </span>
      ) : undefined,
    }
  })

  if (items && items.length === 0) return null
  return (
    <div ref={ref}>
      <ProductShelf title="You may also like" items={shelf} formatPrice={formatPrice} loading={!items} />
    </div>
  )
}

export const RelatedProducts = memo(RelatedProductsImpl)
