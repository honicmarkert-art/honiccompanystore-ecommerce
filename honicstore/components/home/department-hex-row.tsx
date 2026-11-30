"use client"

/**
 * "Shop by department": hexagon (honeycomb) tiles in one row, zig-zagging like a comb. When they don't
 * fit, the row slides on its own every few seconds (loops back to the start), pauses while pointed at,
 * touched or focused, never moves for people who prefer reduced motion, and has arrows on desktop.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { CategoryIcon } from '@/components/home/category-icon'

export type HexDepartment = { id: string; name: string; slug: string; href: string; image: string | null; count: number }

const HEX = 'polygon(50% 0%, 100% 25%, 100% 75%, 50% 100%, 0% 75%, 0% 25%)'
const STEP_MS = 3200

export function DepartmentHexRow({ departments }: { departments: HexDepartment[] }) {
  const row = useRef<HTMLUListElement>(null)
  const [overflow, setOverflow] = useState(false)
  const [atStart, setAtStart] = useState(true)
  const [atEnd, setAtEnd] = useState(false)
  const paused = useRef(false)

  const measure = useCallback(() => {
    const el = row.current
    if (!el) return
    setOverflow(el.scrollWidth > el.clientWidth + 4)
    setAtStart(el.scrollLeft < 4)
    setAtEnd(el.scrollLeft + el.clientWidth >= el.scrollWidth - 4)
  }, [])

  const step = useCallback((dir: 1 | -1) => {
    const el = row.current
    if (!el) return
    const item = el.querySelector('li')
    const w = item ? item.getBoundingClientRect().width + 12 : 140
    if (dir === 1 && el.scrollLeft + el.clientWidth >= el.scrollWidth - 4) el.scrollTo({ left: 0, behavior: 'smooth' })
    else el.scrollBy({ left: dir * w, behavior: 'smooth' })
  }, [])

  useEffect(() => {
    measure()
    const el = row.current
    if (!el) return
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    el.addEventListener('scroll', measure, { passive: true })
    return () => { ro.disconnect(); el.removeEventListener('scroll', measure) }
  }, [measure])

  // gentle auto-slide when the row overflows
  useEffect(() => {
    if (!overflow) return
    if (typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const t = setInterval(() => { if (!paused.current && document.visibilityState === 'visible') step(1) }, STEP_MS)
    return () => clearInterval(t)
  }, [overflow, step])

  return (
    <div className="relative" onMouseEnter={() => { paused.current = true }} onMouseLeave={() => { paused.current = false }} onFocusCapture={() => { paused.current = true }} onBlurCapture={() => { paused.current = false }} onTouchStart={() => { paused.current = true }}>
      {overflow && (
        <>
          <button type="button" onClick={() => step(-1)} disabled={atStart} aria-label="Previous departments"
            className="absolute -left-2 top-[46px] z-20 hidden h-10 w-10 place-items-center rounded-full bg-white text-neutral-700 shadow-md ring-1 ring-neutral-200 transition hover:text-orange-600 disabled:opacity-0 sm:grid">
            <ChevronLeft className="h-5 w-5" />
          </button>
          <button type="button" onClick={() => step(1)} aria-label={atEnd ? 'Back to the first departments' : 'More departments'}
            className="absolute -right-2 top-[46px] z-20 hidden h-10 w-10 place-items-center rounded-full bg-white text-neutral-700 shadow-md ring-1 ring-neutral-200 transition hover:text-orange-600 sm:grid">
            <ChevronRight className="h-5 w-5" />
          </button>
        </>
      )}
      <ul ref={row} className="-mx-4 flex snap-x scroll-px-4 gap-3 overflow-x-auto px-4 pb-9 pt-1 sm:pb-10 [scrollbar-width:none] sm:mx-0 sm:px-1 [&::-webkit-scrollbar]:hidden">
        {departments.map((d, i) => (
          <li key={d.id} className={`w-[92px] shrink-0 snap-start sm:w-[120px] ${i % 2 ? 'translate-y-5 sm:translate-y-6' : ''}`}>
            <Link href={d.href} className="group flex flex-col items-center text-center outline-none">
              {/* hexagon: gradient rim + photo */}
              <span className="relative block h-[92px] w-[80px] transition duration-300 group-hover:-translate-y-1 group-focus-visible:-translate-y-1 sm:h-[118px] sm:w-[102px]" style={{ clipPath: HEX }}>
                <span className="absolute inset-0 bg-gradient-to-br from-orange-300 via-amber-200 to-rose-300 transition duration-300 group-hover:from-orange-500 group-hover:via-amber-400 group-hover:to-rose-500 group-focus-visible:from-orange-500 group-focus-visible:to-rose-500" />
                <span className="absolute inset-[3px] overflow-hidden bg-white" style={{ clipPath: HEX }}>
                  {d.image
                    // eslint-disable-next-line @next/next/no-img-element
                    ? <img src={d.image} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover transition duration-500 group-hover:scale-110" />
                    : <span className="grid h-full w-full place-items-center bg-gradient-to-br from-orange-500 to-amber-500 text-white"><CategoryIcon slug={d.slug} className="h-8 w-8" /></span>}
                  <span className="absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-black/45 to-transparent" aria-hidden />
                  <span className="absolute bottom-[14%] left-1/2 -translate-x-1/2 text-[12px] font-black text-white drop-shadow sm:text-[13px]">{d.count}</span>
                </span>
              </span>
              <span className="mt-2 line-clamp-2 text-[12px] font-semibold leading-tight text-neutral-800 transition group-hover:text-orange-600 sm:text-[13px]">{d.name}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  )
}
