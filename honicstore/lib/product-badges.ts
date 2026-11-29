/**
 * Card badges built only from real numbers (ratings, paid sales, page views). Nothing is shown until
 * the data exists, so a badge is always true.
 */
/** page views from which a product is labelled "Popular" (about the most-viewed 10% today) */
export const POPULAR_VIEWS = 120

export const isPopular = (views: number | null | undefined) => Number(views) >= POPULAR_VIEWS

/** 7 -> "7", 1234 -> "1,000+", 15400 -> "10,000+" (rounded down, never up) */
export function soldLabel(n: number | null | undefined): string {
  const v = Math.floor(Number(n) || 0)
  if (v < 1000) return String(v)
  const step = v >= 10000 ? 10000 : 1000
  return `${(Math.floor(v / step) * step).toLocaleString('en-US')}+`
}
