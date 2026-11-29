/**
 * Product lists without "blocks": a seeded shuffle, then neighbours from the same category are pulled
 * apart wherever another category is available. Same seed = same order (pages that are already on
 * screen never jump around). Only for default / "popular" views: explicit sorts (price, newest) and
 * search results keep their order.
 */

/** small seeded random numbers (mulberry32) */
export function seededRandom(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function seededShuffle<T>(list: T[], seed: number): T[] {
  const rnd = seededRandom(seed)
  const a = [...list]
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]] }
  return a
}

/**
 * Shuffle, then build the list greedily: each next item is the first remaining one whose category
 * differs from the previous item's (falls back to any item when only one category is left).
 */
export function spreadByCategory<T>(list: T[], seed: number, categoryOf: (item: T) => string | null | undefined): T[] {
  if (list.length < 3) return seededShuffle(list, seed)
  const pool = seededShuffle(list, seed)
  const out: T[] = []
  let prev: string | null = null
  while (pool.length) {
    // prefer the category with the most items left, so big categories don't pile up at the end
    const counts = new Map<string, number>()
    for (const p of pool) { const c = String(categoryOf(p) || ''); counts.set(c, (counts.get(c) || 0) + 1) }
    let pick = -1
    let best = -1
    for (let i = 0; i < pool.length; i++) {
      const c = String(categoryOf(pool[i]) || '')
      if (c === prev && counts.size > 1) continue
      const n = counts.get(c) || 0
      if (n > best) { best = n; pick = i }
    }
    if (pick < 0) pick = 0
    const [item] = pool.splice(pick, 1)
    prev = String(categoryOf(item) || '')
    out.push(item)
  }
  return out
}

/** Spread a list that grows page by page: each page is spread on its own, so earlier pages never change. */
export function spreadPaged<T>(list: T[], pageSize: number, seed: number, categoryOf: (item: T) => string | null | undefined): T[] {
  const out: T[] = []
  for (let start = 0; start < list.length; start += pageSize) out.push(...spreadByCategory(list.slice(start, start + pageSize), seed + start, categoryOf))
  return out
}

/** A seed that changes once an hour (server pages that are cached for a while still vary). */
export const hourSeed = () => Math.floor(Date.now() / 3_600_000)
