/**
 * "Shop from your list": the AI reads the shopper's document (parts list, BOM, quotation, note, photo)
 * into items, then each item is looked up in the store with the regular search. Server only.
 */
import { askJson } from '@/lib/visual-search'
import { searchProducts } from '@/lib/product-search'
import type { DocInput } from '@/lib/doc-text'

type AiItem = { name?: string; qty?: number; search?: string; alternatives?: string[]; note?: string }
export type ListMatch = Awaited<ReturnType<typeof searchProducts>>['products'][number]
export type ListLine = {
  line: number
  name: string
  qty: number
  note: string
  search: string
  exact: boolean
  matches: ListMatch[]
}

const MAX_ITEMS = 60

const PROMPT = `You read a shopper's document for an online marketplace in Tanzania (electronics, components, tools, office, home, machines and general goods).
The document can be a parts list, bill of materials, quotation, invoice, order note, chat message or a photo of a handwritten list, in English or Swahili.
Return JSON only: {"items":[{"name":"...","qty":1,"search":"...","alternatives":["..."],"note":"..."}]}
Rules:
- One entry per product the shopper wants. Ignore titles, column headers, totals, prices, taxes, addresses, phone numbers, signatures and notes that are not products.
- name: the item as written (cleaned up, max 80 characters).
- qty: the quantity asked for (a whole number, 1 if not given).
- search: 2-5 English words a shop search box would match, most specific first (e.g. "ESP32 development board", "10k resistor", "A4 paper ream"). Translate Swahili.
- alternatives: up to 2 other, more generic search terms for the same product.
- note: a short value/size/spec to keep in mind (e.g. "1/4 W", "5 V", "30 pins"), or "".
- If the same product appears twice, merge it and add the quantities.
- At most ${MAX_ITEMS} items, in the document's order. If there are no products, return {"items":[]}.`

/** AI: document -> items. */
async function extractItems(doc: DocInput): Promise<AiItem[]> {
  const parts = doc.kind === 'text'
    ? [{ text: `${PROMPT}\n\nDocument "${doc.label}":\n"""\n${doc.text}\n"""` }]
    : [{ text: `${PROMPT}\n\nThe document "${doc.label}" is attached.` }, { inline_data: { mime_type: doc.mimeType, data: doc.data } }]
  const out = await askJson<{ items?: AiItem[] }>(parts, { maxTokens: 6000, timeoutMs: 50_000 })
  if (!out) throw new Error('AI did not answer') // shown as "try again", not as "no products"
  return Array.isArray(out.items) ? out.items.slice(0, MAX_ITEMS) : []
}

const clean = (s: unknown, max: number) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max)

/** Store search for one item: its search words, then the alternatives, then the name as written. */
async function matchItem(it: AiItem): Promise<{ exact: boolean; matches: ListMatch[]; search: string }> {
  const tries = [clean(it.search, 80), ...(Array.isArray(it.alternatives) ? it.alternatives.map((a) => clean(a, 80)) : []), clean(it.name, 80)]
    .filter((t, i, all) => t.length >= 2 && all.indexOf(t) === i)
    .slice(0, 4)
  let loose: { matches: ListMatch[]; search: string } | null = null
  for (const q of tries) {
    const r = await searchProducts({ q, limit: 6 }).catch(() => null)
    if (!r || !r.products.length) continue
    if (r.exact) return { exact: true, matches: r.products, search: q }
    loose ??= { matches: r.products, search: q } // only description matches: keep, try the next words first
  }
  return loose ? { exact: false, ...loose } : { exact: false, matches: [], search: tries[0] || '' }
}

/** A few searches at a time (the database is shared with the shop). */
async function mapLimit<T, R>(list: T[], size: number, fn: (x: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(list.length)
  let next = 0
  await Promise.all(Array.from({ length: Math.min(size, list.length) }, async () => {
    while (next < list.length) { const i = next++; out[i] = await fn(list[i], i) }
  }))
  return out
}

export async function readShoppingList(doc: DocInput): Promise<ListLine[]> {
  const items = (await extractItems(doc)).filter((it) => clean(it.name, 80) || clean(it.search, 80))
  return mapLimit(items, 6, async (it, i) => {
    const m = await matchItem(it)
    const qty = Math.min(Math.max(Math.round(Number(it.qty) || 1), 1), 9999)
    return { line: i + 1, name: clean(it.name, 80) || clean(it.search, 80), qty, note: clean(it.note, 60), search: m.search, exact: m.exact, matches: m.matches }
  })
}
