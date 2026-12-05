/**
 * Reads a customer's shopping list for the in-shop order page (/store): a photo of a handwritten list,
 * a PDF or text file, or a voice recording, in Swahili or English. Gemini lists the items and matches
 * each one to a product on Honic's shelves (or to none). Server only.
 */
import { getSupabaseClient } from '@/lib/supabase-server'
import { askJson } from '@/lib/visual-search'
import { shelfQuery, storeCategoryIds, toStoreProduct, type StoreProduct } from '@/lib/store-order'

export const READ_TYPES: Record<string, 'image' | 'pdf' | 'audio' | 'text'> = {
  'image/jpeg': 'image', 'image/png': 'image', 'image/webp': 'image', 'image/heic': 'image', 'image/heif': 'image',
  'application/pdf': 'pdf',
  'audio/webm': 'audio', 'audio/ogg': 'audio', 'audio/mpeg': 'audio', 'audio/mp3': 'audio', 'audio/mp4': 'audio', 'audio/aac': 'audio', 'audio/wav': 'audio', 'audio/x-wav': 'audio', 'audio/x-m4a': 'audio',
  'text/plain': 'text', 'text/csv': 'text',
}

export type ReadItem = { text: string; quantity: number; product: StoreProduct | null; optionId: number | null }

let cache: { at: number; products: StoreProduct[] } | null = null
async function shelf(): Promise<StoreProduct[]> {
  if (cache && Date.now() - cache.at < 5 * 60_000) return cache.products
  const db = getSupabaseClient()
  const { data, error } = await shelfQuery(db, await storeCategoryIds(db)).limit(2000)
  if (error) throw new Error('catalog')
  cache = { at: Date.now(), products: (data || []).map((p) => toStoreProduct(p as never)) }
  return cache.products
}

const PROMPT = (catalog: string) => `You help customers inside Honic Company Store, a shop in Dar es Salaam, Tanzania. This counter sells DIY electronic components: boards, sensors, modules, parts, kits, tools and accessories for electronics projects.
The attachment is the customer's shopping list: a photo of a handwritten or printed list, a document, or a voice recording. It may be in Swahili, English or both, with abbreviations and spelling mistakes.

1. List every item the customer wants, in order. Keep each one as the customer wrote or said it, cleaned up (fix obvious spelling only), WITHOUT the quantity in the text. Quantity: the number they asked for (default 1). Ignore prices, totals, greetings and anything that is not an item.
2. Match each item to ONE product from the shop's catalog below, only if it is clearly the same thing (same type and same model/size/value when one was given). If the customer asked for a specific option (colour, size, value), give its option id. If nothing in the catalog is the same thing, use null: never guess a different product.

Catalog, one per line: id | name | options as optionId=name
${catalog}

Answer with JSON only:
{"items":[{"text":"what the customer asked for","quantity":1,"productId":123 or null,"optionId":456 or null}]}
If the attachment has no shopping list at all, answer {"items":[]}.`

/** Reads the list. Returns null when the AI could not answer. */
export async function readList(input: { mimeType: string; data: string } | { text: string }): Promise<ReadItem[] | null> {
  const products = await shelf()
  const catalog = products.map((p) => `${p.id} | ${p.name.replace(/\|/g, '/')}${p.options.length ? ` | ${p.options.map((o) => `${o.id}=${o.name.replace(/\|/g, '/')}`).join(', ')}` : ''}`).join('\n')
  const part = 'text' in input ? { text: `Customer's list:\n${input.text.slice(0, 6000)}` } : { inline_data: { mime_type: input.mimeType, data: input.data } }
  const answer = await askJson<{ items?: { text?: unknown; quantity?: unknown; productId?: unknown; optionId?: unknown }[] }>(
    [{ text: PROMPT(catalog) }, part],
    { maxTokens: 4000, timeoutMs: 45_000 },
  )
  if (!answer || !Array.isArray(answer.items)) return null
  const byId = new Map(products.map((p) => [p.id, p]))
  return answer.items.slice(0, 40).flatMap((i) => {
    const text = typeof i.text === 'string' ? i.text.replace(/\s+/g, ' ').trim().slice(0, 120) : ''
    if (!text) return []
    const quantity = Math.min(50, Math.max(1, Math.round(Number(i.quantity) || 1)))
    const product = byId.get(Number(i.productId)) || null
    const option = product?.options.find((o) => o.id === Number(i.optionId)) || null
    return [{ text, quantity, product, optionId: option?.id ?? null }]
  })
}
