'use client'

/**
 * "Shop from your list": the shopper uploads any document (Excel, CSV, PDF, Word, photo…) or pastes a list,
 * AI reads the items (/api/search/list), and each line shows the store's best match with other choices.
 * Filter the lines, tick what you want, set quantities and add everything to the cart at once.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import {
  AlertCircle, Check, ChevronDown, ClipboardList, ExternalLink, FileUp, Loader2, Minus, Plus, Search,
  ShoppingCart, Sparkles, Upload, X,
} from 'lucide-react'
import { useCart } from '@/hooks/use-cart'
import { useToast } from '@/hooks/use-toast'
import { productCardImg } from '@/lib/image-optimize'

type Variant = { id: number | string; price?: number | string; stock_quantity?: number | null; stockQuantity?: number | null }
type Match = {
  id: number
  name: string
  slug?: string | null
  price: number
  image?: string | null
  stockQuantity?: number | null
  stock_quantity?: number | null
  inStock?: boolean | null
  variants?: Variant[]
  importChina?: boolean | null
  import_china?: boolean | null
}
type Line = { line: number; name: string; qty: number; note: string; search: string; exact: boolean; matches: Match[] }
type Row = Line & { pick: number; selected: boolean; searching?: boolean }
type Filter = 'all' | 'ready' | 'check' | 'missing'

const ACCEPT = '.xlsx,.xlsm,.xls,.csv,.tsv,.txt,.pdf,.docx,.doc,.pptx,.ods,.odt,.json,.md,.html,.htm,image/*'

const isImport = (p: Match) => !!(p.importChina || p.import_china)
const needsPage = (p: Match) => isImport(p) || (p.variants?.length ?? 0) > 1
const stockOf = (p: Match) => {
  const v = p.variants?.length === 1 ? p.variants[0] : null
  return Math.max(0, Number(v ? (v.stock_quantity ?? v.stockQuantity) : (p.stockQuantity ?? p.stock_quantity)) || 0)
}
const priceOf = (p: Match) => {
  const v = p.variants?.length === 1 ? p.variants[0] : null
  return Number(v?.price) || Number(p.price) || 0
}
const hrefOf = (p: Match) => (isImport(p) ? `/buy-from-china/${p.id}` : `/products/${p.id}-${encodeURIComponent(p.slug || p.name || 'product')}`)
const canAdd = (p?: Match) => !!p && !needsPage(p) && stockOf(p) > 0
/** the first match that can go straight into the cart (local, in stock), else the best match */
const bestPick = (ms: Match[]) => Math.max(0, ms.findIndex((m) => canAdd(m)))

export function ShopFromList({ open, onClose, initialFile, formatPrice }: {
  open: boolean
  onClose: () => void
  initialFile?: File | null
  formatPrice: (n: number) => string
}) {
  const { addItem } = useCart()
  const { toast } = useToast()
  const fileRef = useRef<HTMLInputElement>(null)
  const [stage, setStage] = useState<'pick' | 'reading' | 'done'>('pick')
  const [step, setStep] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [fileName, setFileName] = useState('')
  const [pasted, setPasted] = useState('')
  const [rows, setRows] = useState<Row[]>([])
  const [filter, setFilter] = useState<Filter>('all')
  const [find, setFind] = useState('')
  const [adding, setAdding] = useState(false)
  const [added, setAdded] = useState(0)
  const [drag, setDrag] = useState(false)

  const reset = () => { setStage('pick'); setRows([]); setError(null); setFileName(''); setAdded(0); setFilter('all'); setFind('') }

  const send = useCallback(async (body: FormData, label: string) => {
    setError(null); setFileName(label); setStage('reading'); setStep(0); setAdded(0)
    const timer = setInterval(() => setStep((s) => Math.min(s + 1, 2)), 2600)
    try {
      const r = await fetch('/api/search/list', { method: 'POST', body })
      const d = await r.json().catch(() => null)
      if (!r.ok || !Array.isArray(d?.items)) throw new Error(d?.error || 'Reading the list failed. Please try again.')
      setRows((d.items as Line[]).map((l) => { const pick = bestPick(l.matches); return { ...l, pick, selected: l.exact && canAdd(l.matches[pick]) } }))
      setFilter('all'); setFind('')
      setStage('done')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Reading the list failed.')
      setStage('pick')
    } finally {
      clearInterval(timer)
    }
  }, [])

  const sendFile = useCallback((f: File) => {
    if (f.size > 10 * 1024 * 1024) { setError('That file is too big (10 MB at most).'); return }
    const fd = new FormData(); fd.append('file', f)
    send(fd, f.name)
  }, [send])
  const sendText = () => {
    if (pasted.trim().length < 2) { setError('Type or paste your list first.'); return }
    const fd = new FormData(); fd.append('text', pasted)
    send(fd, 'Your typed list')
  }

  // a file chosen from the search bar opens the panel already reading it
  const startedWith = useRef<File | null>(null)
  useEffect(() => {
    if (open && initialFile && startedWith.current !== initialFile) { startedWith.current = initialFile; sendFile(initialFile) }
  }, [open, initialFile, sendFile])

  // Esc closes; the page behind does not scroll
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev }
  }, [open, onClose])

  const update = (line: number, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.line === line ? { ...r, ...patch } : r)))

  const searchAgain = async (row: Row, q: string) => {
    if (q.trim().length < 2) return
    update(row.line, { searching: true })
    try {
      const d = await fetch(`/api/search?q=${encodeURIComponent(q.trim())}&limit=6`).then((r) => r.json())
      const matches = (Array.isArray(d?.products) ? d.products : []) as Match[]
      const pick = bestPick(matches)
      update(row.line, { matches, pick, exact: d?.exact !== false && matches.length > 0, search: q.trim(), selected: canAdd(matches[pick]), searching: false })
    } catch {
      update(row.line, { searching: false })
    }
  }

  const status = (r: Row): Exclude<Filter, 'all'> => (!r.matches.length ? 'missing' : r.exact && canAdd(r.matches[r.pick]) ? 'ready' : 'check')
  const counts = useMemo(() => {
    const c = { all: rows.length, ready: 0, check: 0, missing: 0 }
    for (const r of rows) c[status(r)]++
    return c
  }, [rows])
  const shown = rows.filter((r) => (filter === 'all' || status(r) === filter) && (!find.trim() || `${r.name} ${r.matches[r.pick]?.name || ''}`.toLowerCase().includes(find.trim().toLowerCase())))
  const chosen = rows.filter((r) => r.selected && canAdd(r.matches[r.pick]))
  const total = chosen.reduce((s, r) => s + priceOf(r.matches[r.pick]) * Math.min(r.qty, stockOf(r.matches[r.pick])), 0)

  const addAll = async () => {
    if (!chosen.length) return
    setAdding(true)
    let ok = 0, trimmed = 0
    for (const r of chosen) {
      const p = r.matches[r.pick]
      const qty = Math.min(r.qty, stockOf(p))
      if (qty < r.qty) trimmed++
      const v = p.variants?.length === 1 ? p.variants[0] : undefined
      try {
        await addItem(p.id, qty, v?.id != null ? String(v.id) : undefined, {}, priceOf(p), undefined, undefined, p as never)
        ok++
      } catch { /* keep going */ }
    }
    setAdding(false)
    setAdded(ok)
    setRows((rs) => rs.map((r) => (r.selected && canAdd(r.matches[r.pick]) ? { ...r, selected: false } : r)))
    toast({ title: `Added ${ok} ${ok === 1 ? 'item' : 'items'} to cart`, description: trimmed ? `${trimmed} ${trimmed === 1 ? 'item was' : 'items were'} limited to the stock we have.` : 'Open the cart to check out.' })
  }

  if (!open) return null

  const chip = (f: Filter, label: string, tone: string) => (
    <button
      key={f}
      onClick={() => setFilter(f)}
      aria-pressed={filter === f}
      className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-bold ring-1 transition ${filter === f ? 'bg-neutral-950 text-white ring-neutral-950' : `bg-white ring-neutral-200 hover:ring-neutral-400 ${tone}`}`}
    >
      {label} <span className="opacity-60">{counts[f]}</span>
    </button>
  )

  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-black/50 backdrop-blur-[2px] sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label="Shop from your list" onClick={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="flex max-h-[94dvh] w-full max-w-3xl flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:max-h-[90vh] sm:rounded-3xl">
        {/* header */}
        <div className="flex items-center gap-3 border-b border-neutral-100 px-4 py-3 sm:px-5">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-orange-500 to-rose-500 text-white"><ClipboardList className="h-5 w-5" /></span>
          <div className="min-w-0 flex-1">
            <p className="text-[15px] font-black leading-tight">Shop from your list</p>
            <p className="truncate text-xs text-neutral-500">{stage === 'done' ? `${fileName} · ${rows.length} ${rows.length === 1 ? 'item' : 'items'} read` : 'Excel, CSV, PDF, Word, photo or any text: AI finds the products'}</p>
          </div>
          {stage === 'done' && <button onClick={reset} className="hidden rounded-full border border-neutral-200 px-3 py-1.5 text-xs font-semibold hover:border-orange-500 sm:block">New list</button>}
          <button onClick={onClose} aria-label="Close" className="grid h-9 w-9 place-items-center rounded-full hover:bg-neutral-100"><X className="h-5 w-5" /></button>
        </div>

        {/* pick a file / paste */}
        {stage === 'pick' && (
          <div className="overflow-y-auto p-4 sm:p-5">
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              onDragOver={(e) => { e.preventDefault(); setDrag(true) }}
              onDragLeave={() => setDrag(false)}
              onDrop={(e) => { e.preventDefault(); setDrag(false); const f = e.dataTransfer.files?.[0]; if (f) sendFile(f) }}
              className={`flex w-full flex-col items-center gap-2 rounded-3xl border-2 border-dashed px-4 py-8 text-center transition ${drag ? 'border-orange-500 bg-orange-50' : 'border-neutral-300 bg-neutral-50 hover:border-orange-400 hover:bg-orange-50/50'}`}
            >
              <span className="grid h-12 w-12 place-items-center rounded-2xl bg-white text-orange-600 shadow-sm ring-1 ring-neutral-200"><Upload className="h-6 w-6" /></span>
              <b className="text-sm">Upload your list</b>
              <span className="text-xs text-neutral-500">Tap to choose, or drop a file here · up to 10 MB</span>
              <span className="mt-1 flex flex-wrap justify-center gap-1.5 text-[10.5px] font-bold text-neutral-600">
                {['Excel', 'CSV', 'PDF', 'Word', 'Photo', 'Text'].map((t) => <span key={t} className="rounded-full bg-white px-2 py-0.5 ring-1 ring-neutral-200">{t}</span>)}
              </span>
            </button>
            <input ref={fileRef} type="file" accept={ACCEPT} hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) sendFile(f); e.target.value = '' }} />

            <div className="my-4 flex items-center gap-3 text-xs font-semibold text-neutral-400"><span className="h-px flex-1 bg-neutral-200" />or type it<span className="h-px flex-1 bg-neutral-200" /></div>
            <textarea
              value={pasted}
              onChange={(e) => setPasted(e.target.value)}
              rows={5}
              placeholder={'One item per line, e.g.\n2 × ESP32\n10 resistors 220 ohm\nbreadboard\nkaratasi A4 boksi 1'}
              className="w-full rounded-2xl border border-neutral-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-orange-500"
            />
            <button onClick={sendText} className="mt-2 flex w-full items-center justify-center gap-2 rounded-2xl bg-neutral-950 py-3 text-sm font-bold text-white hover:bg-neutral-800">
              <Sparkles className="h-4 w-4" /> Find these products
            </button>
            {error && <p role="alert" className="mt-3 flex items-start gap-2 rounded-2xl bg-red-50 px-3 py-2.5 text-sm text-red-700"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />{error}</p>}
            <p className="mt-3 text-center text-[11px] text-neutral-400">Your file is read once to find products and is not saved.</p>
          </div>
        )}

        {/* reading */}
        {stage === 'reading' && (
          <div className="flex flex-col items-center gap-4 px-6 py-14 text-center">
            <span className="relative grid h-16 w-16 place-items-center">
              <span className="absolute inset-0 animate-ping rounded-full bg-orange-400/30" />
              <span className="relative grid h-16 w-16 place-items-center rounded-full bg-gradient-to-br from-orange-500 to-rose-500 text-white"><Sparkles className="h-7 w-7" /></span>
            </span>
            <p className="max-w-xs truncate text-sm font-bold">{fileName}</p>
            <ol className="space-y-1.5 text-left text-sm">
              {['Reading the document', 'Picking out the items and quantities', 'Finding them in the store'].map((t, i) => (
                <li key={t} className={`flex items-center gap-2 ${i <= step ? 'text-neutral-900' : 'text-neutral-400'}`}>
                  {i < step ? <Check className="h-4 w-4 text-emerald-600" /> : i === step ? <Loader2 className="h-4 w-4 animate-spin text-orange-500" /> : <span className="h-4 w-4 rounded-full border-2 border-neutral-200" />}
                  {t}
                </li>
              ))}
            </ol>
          </div>
        )}

        {/* results */}
        {stage === 'done' && (
          <>
            <div className="space-y-2 border-b border-neutral-100 px-4 py-2.5 sm:px-5">
              <div className="-mx-4 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:px-0 [&::-webkit-scrollbar]:hidden">
                {chip('all', 'All', '')}
                {chip('ready', 'Ready', 'text-emerald-700')}
                {chip('check', 'Check', 'text-amber-700')}
                {chip('missing', 'Not found', 'text-red-700')}
              </div>
              <label className="flex items-center gap-2 rounded-xl bg-neutral-100 px-3 py-2">
                <Search className="h-4 w-4 text-neutral-400" />
                <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Filter the list" className="w-full bg-transparent text-sm outline-none" />
                {find && <button onClick={() => setFind('')} aria-label="Clear filter"><X className="h-4 w-4 text-neutral-400" /></button>}
              </label>
            </div>

            <ul className="flex-1 divide-y divide-neutral-100 overflow-y-auto">
              {shown.length === 0 && <li className="px-5 py-10 text-center text-sm text-neutral-500">No items here.</li>}
              {shown.map((r) => {
                const p = r.matches[r.pick]
                const st = status(r)
                const stock = p ? stockOf(p) : 0
                return (
                  <li key={r.line} className="px-4 py-3 sm:px-5">
                    {/* what the list asked for */}
                    <div className="flex items-start gap-2">
                      <span className={`mt-0.5 shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-black uppercase tracking-wide ${st === 'ready' ? 'bg-emerald-50 text-emerald-700' : st === 'check' ? 'bg-amber-50 text-amber-700' : 'bg-red-50 text-red-700'}`}>{st === 'ready' ? 'Ready' : st === 'check' ? 'Check' : 'Not found'}</span>
                      <p className="min-w-0 flex-1 text-[13px] leading-snug text-neutral-600"><b className="text-neutral-900">{r.qty} ×</b> {r.name}{r.note && <span className="text-neutral-400"> · {r.note}</span>}</p>
                    </div>

                    {p ? (
                      <div className="mt-2 flex items-center gap-3 rounded-2xl bg-neutral-50 p-2 ring-1 ring-neutral-100">
                        <input
                          type="checkbox"
                          checked={r.selected && canAdd(p)}
                          disabled={!canAdd(p)}
                          onChange={(e) => update(r.line, { selected: e.target.checked })}
                          aria-label={`Add ${p.name}`}
                          className="h-5 w-5 shrink-0 accent-orange-500 disabled:opacity-30"
                        />
                        <Link href={hrefOf(p)} target="_blank" className="relative h-14 w-14 shrink-0 overflow-hidden rounded-xl bg-white ring-1 ring-neutral-200">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={productCardImg(p.image)} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-contain p-1" />
                        </Link>
                        <div className="min-w-0 flex-1">
                          <Link href={hrefOf(p)} target="_blank" className="line-clamp-2 text-[13px] font-semibold leading-snug hover:text-orange-600">{p.name}</Link>
                          <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs">
                            <b className="text-orange-600">{formatPrice(priceOf(p))}</b>
                            {needsPage(p)
                              ? <Link href={hrefOf(p)} target="_blank" className="inline-flex items-center gap-0.5 font-semibold text-sky-700">{isImport(p) ? 'Import: order on its page' : 'Choose option'} <ExternalLink className="h-3 w-3" /></Link>
                              : stock > 0
                                ? <span className={stock < r.qty ? 'text-amber-700' : 'text-emerald-700'}>{stock < r.qty ? `Only ${stock} in stock` : 'In stock'}</span>
                                : <span className="text-red-600">Out of stock</span>}
                          </p>
                        </div>
                        {canAdd(p) && (
                          <div className="flex shrink-0 items-center rounded-full bg-white ring-1 ring-neutral-200">
                            <button onClick={() => update(r.line, { qty: Math.max(1, r.qty - 1) })} aria-label="Less" className="grid h-8 w-8 place-items-center"><Minus className="h-3.5 w-3.5" /></button>
                            <span className="w-7 text-center text-sm font-bold tabular-nums">{r.qty}</span>
                            <button onClick={() => update(r.line, { qty: Math.min(9999, r.qty + 1) })} aria-label="More" className="grid h-8 w-8 place-items-center"><Plus className="h-3.5 w-3.5" /></button>
                          </div>
                        )}
                      </div>
                    ) : null}

                    {/* other choices */}
                    {r.matches.length > 1 && (
                      <details className="group mt-1.5">
                        <summary className="flex cursor-pointer list-none items-center gap-1 text-xs font-semibold text-neutral-500 hover:text-orange-600">
                          <ChevronDown className="h-3.5 w-3.5 transition group-open:rotate-180" /> {r.matches.length - 1} other {r.matches.length - 1 === 1 ? 'choice' : 'choices'}
                        </summary>
                        <div className="-mx-4 mt-2 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:px-0">
                          {r.matches.map((m, i) => i === r.pick ? null : (
                            <button key={m.id} onClick={() => update(r.line, { pick: i, selected: canAdd(m) })} className="flex w-44 shrink-0 items-center gap-2 rounded-xl bg-white p-1.5 text-left ring-1 ring-neutral-200 hover:ring-orange-400">
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img src={productCardImg(m.image)} alt="" loading="lazy" className="h-10 w-10 shrink-0 rounded-lg object-contain" />
                              <span className="min-w-0">
                                <span className="line-clamp-2 text-[11.5px] leading-tight">{m.name}</span>
                                <b className="text-[11.5px] text-orange-600">{formatPrice(priceOf(m))}</b>
                              </span>
                            </button>
                          ))}
                        </div>
                      </details>
                    )}

                    {/* not found / not sure: search with other words */}
                    {st !== 'ready' && (
                      <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); const q = new FormData(e.currentTarget).get('q'); searchAgain(r, String(q || '')) }}>
                        <input name="q" defaultValue={r.search || r.name} className="min-w-0 flex-1 rounded-xl border border-neutral-200 px-3 py-1.5 text-xs outline-none focus:border-orange-500" aria-label="Search with other words" />
                        <button disabled={r.searching} className="flex shrink-0 items-center gap-1 rounded-xl bg-neutral-100 px-3 text-xs font-semibold hover:bg-neutral-200">
                          {r.searching ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />} Search
                        </button>
                      </form>
                    )}
                  </li>
                )
              })}
            </ul>

            {/* footer */}
            <div className="border-t border-neutral-200 bg-white px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-5">
              {added > 0 && (
                <p className="mb-2 flex items-center justify-between gap-2 rounded-xl bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">
                  <span className="flex items-center gap-1.5"><Check className="h-4 w-4" /> {added} added to your cart</span>
                  <Link href="/cart" className="underline">Go to cart</Link>
                </p>
              )}
              <div className="flex items-center gap-3">
                <div className="min-w-0 flex-1">
                  <p className="text-xs text-neutral-500">{chosen.length} of {rows.length} ticked</p>
                  <p className="text-lg font-black tabular-nums">{formatPrice(total)}</p>
                </div>
                <button onClick={reset} className="rounded-2xl border border-neutral-200 px-3 py-3 text-sm font-semibold sm:hidden" aria-label="New list"><FileUp className="h-4 w-4" /></button>
                <button
                  onClick={addAll}
                  disabled={!chosen.length || adding}
                  className="flex items-center gap-2 rounded-2xl bg-orange-500 px-5 py-3 text-sm font-bold text-white hover:bg-orange-600 disabled:opacity-40"
                >
                  {adding ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShoppingCart className="h-4 w-4" />} Add {chosen.length || ''} to cart
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
