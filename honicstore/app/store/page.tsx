'use client'

/**
 * /store: opened from the QR code inside the shop. The customer picks shelf products on their phone,
 * sends the order to the counter (gets a number like C-14), and pays by phone now or at the counter.
 * The counter sees it in "Waiting at the counter". The cart and the sent order are kept on the phone.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { CheckCircle2, Loader2, Minus, Plus, Search, ShoppingBag, Smartphone, Store, Trash2, X } from 'lucide-react'
import { ListCapture, type Line } from './list-capture' // Line.request: asked for but not on the website (no price), for the counter
import { BrandMark } from '@/components/brand-logo'
import { productCardImg } from '@/lib/image-optimize'
import { MIN_PAYMENT_TZS } from '@/lib/policies'

type Option = { id: number; name: string; price: number; stock: number }
type Product = { id: number; name: string; image: string | null; price: number; stock: number; options: Option[] }

type Sent = { reference: string; code: string }
type Status = { code: string; name: string; total: number; status: 'waiting' | 'paid' | 'done' | 'removed'; today: boolean; items: { name: string; option: string | null; quantity: number; price: number }[]; requests: { text: string; quantity: number }[] }

const CART = 'honic-store-cart'
const SENT = 'honic-store-order'
const tsh = (n: number) => `TSh ${Math.round(n).toLocaleString('en-US')}`
const read = <T,>(k: string, fallback: T): T => { try { const v = localStorage.getItem(k); return v ? (JSON.parse(v) as T) : fallback } catch { return fallback } }
const save = (k: string, v: unknown) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)) } catch { /* private mode */ } }
const validPhone = (raw: string) => { const d = raw.replace(/\D/g, ''); return /^[67]\d{8}$/.test(d.startsWith('255') ? d.slice(3) : d.startsWith('0') ? d.slice(1) : d) }

export default function StoreOrderPage() {
  const [ready, setReady] = useState(false)
  const [cart, setCart] = useState<Line[]>([])
  const [sent, setSent] = useState<Sent | null>(null)
  // saved on this phone; read after the first render so the server and the browser show the same first screen
  useEffect(() => { const t = setTimeout(() => { setCart(read<Line[]>(CART, [])); setSent(read<Sent | null>(SENT, null)); setReady(true) }, 0); return () => clearTimeout(t) }, [])
  useEffect(() => { if (ready) save(CART, cart.length ? cart : null) }, [cart, ready])

  const startAgain = () => { save(SENT, null); setSent(null) }
  const onSent = (s: Sent) => { save(SENT, s); setSent(s); setCart([]) }

  return (
    <div className="min-h-screen bg-neutral-50 text-neutral-900 dark:bg-neutral-950 dark:text-neutral-100">
      <header className="sticky top-0 z-30 border-b border-neutral-200 bg-white/95 backdrop-blur dark:border-neutral-800 dark:bg-neutral-950/95">
        <div className="mx-auto flex max-w-3xl items-center gap-3 px-4 py-3">
          <BrandMark className="h-9 w-9 shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-black tracking-tight">Order DIY components</p>
            <p className="truncate text-xs text-neutral-500">Agiza ukiwa dukani · Honic Market</p>
          </div>
          <Link href="/" className="shrink-0 text-xs font-semibold text-neutral-500 hover:text-orange-600">Website</Link>
        </div>
      </header>
      <main className="mx-auto max-w-3xl px-4 pb-40 pt-4">
        {!ready ? <p className="py-20 text-center text-sm text-neutral-500"><Loader2 className="mx-auto mb-2 h-5 w-5 animate-spin" />Loading…</p>
          : sent ? <SentOrder sent={sent} onNew={startAgain} />
            : <Shop cart={cart} setCart={setCart} onSent={onSent} />}
      </main>
    </div>
  )
}

/* ---------- picking products ---------- */

function Shop({ cart, setCart, onSent }: { cart: Line[]; setCart: (f: (c: Line[]) => Line[]) => void; onSent: (s: Sent) => void }) {
  const [q, setQ] = useState('')
  const [products, setProducts] = useState<Product[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [choosing, setChoosing] = useState<number | null>(null)
  const [review, setReview] = useState(false)

  useEffect(() => {
    let live = true
    const t = setTimeout(() => {
      fetch(`/api/store/products?q=${encodeURIComponent(q.trim())}`, { cache: 'no-store' })
        .then(async (r) => { const d = await r.json(); if (!live) return; if (!r.ok) throw new Error(d.error); setProducts(d.products); setError(null) })
        .catch(() => live && setError('Could not load the products. Check your internet and try again.'))
    }, q ? 250 : 0)
    return () => { live = false; clearTimeout(t) }
  }, [q])

  const inCart = (key: string) => cart.find((l) => l.key === key)?.quantity || 0
  // A part that is not on the website: sent to the counter by name, priced (or removed) there
  const asking = q.trim().replace(/\s+/g, ' ').slice(0, 120)
  const askedCount = cart.filter((l) => l.request).length
  const [askedNow, setAskedNow] = useState<string | null>(null)
  const ask = () => {
    if (asking.length < 2) return
    const key = `ask-${asking.toLowerCase()}`
    setCart((c) => {
      const i = c.findIndex((l) => l.key === key)
      if (i >= 0) return c.map((l, j) => (j === i ? { ...l, quantity: Math.min(50, l.quantity + 1) } : l))
      if (c.filter((l) => l.request).length >= 20) return c
      return [...c, { key, productId: 0, optionId: null, name: asking, option: null, price: 0, quantity: 1, stock: 50, image: null, request: true }]
    })
    setAskedNow(asking); setQ('')
  }
  const add = (p: Product, o?: Option) => {
    if (p.options.length && !o) { setChoosing(choosing === p.id ? null : p.id); return }
    const key = `${p.id}-${o?.id ?? 0}`
    const stock = o ? o.stock : p.stock
    setCart((c) => c.some((l) => l.key === key)
      ? c.map((l) => (l.key === key ? { ...l, quantity: Math.min(stock, l.quantity + 1), stock } : l))
      : [...c, { key, productId: p.id, optionId: o?.id ?? null, name: p.name, option: o?.name ?? null, price: o ? o.price : p.price, quantity: 1, stock, image: p.image }])
    setChoosing(null)
  }
  const count = cart.reduce((n, l) => n + l.quantity, 0)
  const total = cart.reduce((n, l) => n + l.price * l.quantity, 0)

  if (review) return <Review cart={cart} setCart={setCart} total={total} onBack={() => setReview(false)} onSent={onSent} />

  return (
    <>
      <div className="mb-4 rounded-2xl bg-orange-50 p-4 text-sm text-orange-900 dark:bg-orange-950/40 dark:text-orange-200">
        <p className="font-bold">How it works · Inavyofanya kazi</p>
        <ol className="mt-1 list-decimal space-y-0.5 pl-5">
          <li>Add the DIY electronic components you need: boards, sensors, modules, parts and tools.</li>
          <li>Send it to the counter. You get a number, like C-14.</li>
          <li>Pay by phone now, or pay at the counter. Collect your items at the counter.</li>
        </ol>
      </div>
      <ListCapture onAdd={(lines) => setCart((c) => {
        const out = [...c]
        for (const l of lines) {
          const i = out.findIndex((x) => x.key === l.key)
          if (i >= 0) out[i] = { ...out[i], quantity: l.request ? out[i].quantity + l.quantity : Math.min(l.stock, out[i].quantity + l.quantity) }
          else out.push(l)
        }
        return out
      })} />
      <label className="relative block">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-neutral-400" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search components · Tafuta vifaa" aria-label="Search products" type="search"
          className="w-full rounded-2xl border border-neutral-200 bg-white py-3 pl-10 pr-4 text-base outline-none focus:border-orange-400 dark:border-neutral-800 dark:bg-neutral-900" />
      </label>

      {asking.length >= 2 && (
        <div className="mt-3 flex items-center gap-3 rounded-2xl border border-dashed border-amber-300 bg-amber-50 p-3 text-sm dark:border-amber-800 dark:bg-amber-950/30">
          <p className="min-w-0 flex-1 text-amber-900 dark:text-amber-200">
            Can&apos;t find <b className="break-words">&ldquo;{asking}&rdquo;</b>? Ask the counter for it. <span className="text-amber-800/80 dark:text-amber-300/80">· Hukipati? Omba kaunta. They check it and give the price.</span>
          </p>
          <button type="button" onClick={ask} disabled={askedCount >= 20 && !cart.some((l) => l.key === `ask-${asking.toLowerCase()}`)}
            className="inline-flex min-h-10 shrink-0 items-center gap-1 rounded-xl bg-amber-600 px-3 text-sm font-bold text-white hover:bg-amber-700 disabled:opacity-50">
            <Plus className="h-4 w-4" /> Ask · Omba
          </button>
        </div>
      )}
      {askedNow && asking.length < 2 && (
        <p className="mt-3 rounded-2xl bg-emerald-50 p-3 text-sm text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300" role="status">
          Added &ldquo;{askedNow}&rdquo;: the counter will check it and give the price. · Imeongezwa.
        </p>
      )}

      {error && <p className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {!products && !error && <p className="py-16 text-center text-sm text-neutral-500"><Loader2 className="mx-auto mb-2 h-5 w-5 animate-spin" />Loading products…</p>}
      {products && !products.length && <p className="py-16 text-center text-sm text-neutral-500">Nothing found on our list. Use &ldquo;Ask · Omba&rdquo; above and the counter will check it.</p>}

      <ul className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
        {products?.map((p) => {
          const stock = p.options.length ? p.options.reduce((n, o) => n + o.stock, 0) : p.stock
          const added = p.options.length ? cart.filter((l) => l.productId === p.id).reduce((n, l) => n + l.quantity, 0) : inCart(`${p.id}-0`)
          const full = !p.options.length && added >= p.stock
          const prices = p.options.length ? p.options.map((o) => o.price) : [p.price]
          return (
            <li key={p.id} className="rounded-2xl border border-neutral-200 bg-white p-3 dark:border-neutral-800 dark:bg-neutral-900">
              <div className="flex gap-3">
                <div className="h-20 w-20 shrink-0 overflow-hidden rounded-xl bg-neutral-100 dark:bg-neutral-800">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {p.image ? <img src={productCardImg(p.image)} alt="" className="h-full w-full object-contain" loading="lazy" /> : <ShoppingBag className="m-6 h-8 w-8 text-neutral-300" />}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="line-clamp-2 text-sm font-semibold leading-snug">{p.name}</p>
                  <p className="mt-1 text-base font-black text-orange-600">{Math.min(...prices) === Math.max(...prices) ? tsh(prices[0]) : `${tsh(Math.min(...prices))} – ${tsh(Math.max(...prices))}`}</p>
                  <div className="mt-1.5 flex items-center justify-between gap-2">
                    <span className={`text-xs ${stock > 0 ? 'text-neutral-500' : 'font-semibold text-red-600'}`}>{stock > 0 ? `${stock} in the shop` : 'Out of stock'}</span>
                    <button type="button" onClick={() => add(p)} disabled={stock <= 0 || full}
                      className="inline-flex min-h-10 items-center gap-1 rounded-xl bg-orange-600 px-3 text-sm font-bold text-white hover:bg-orange-700 disabled:bg-neutral-300 dark:disabled:bg-neutral-700">
                      <Plus className="h-4 w-4" /> {added ? `Add (${added})` : 'Add'}
                    </button>
                  </div>
                </div>
              </div>
              {choosing === p.id && (
                <div className="mt-3 border-t border-neutral-100 pt-3 dark:border-neutral-800">
                  <p className="mb-2 text-xs font-bold text-neutral-500">Choose an option · Chagua aina</p>
                  <div className="flex flex-wrap gap-2">
                    {p.options.map((o) => {
                      const full = inCart(`${p.id}-${o.id}`) >= o.stock
                      return (
                        <button key={o.id} type="button" onClick={() => add(p, o)} disabled={o.stock <= 0 || full}
                          className="min-h-10 rounded-xl border border-neutral-200 px-3 text-left text-sm hover:border-orange-400 disabled:opacity-40 dark:border-neutral-700">
                          <span className="font-semibold">{o.name}</span> <span className="text-neutral-500">· {tsh(o.price)}{o.stock <= 0 ? ' · out' : ''}</span>
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}
            </li>
          )
        })}
      </ul>

      {count > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-neutral-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur dark:border-neutral-800 dark:bg-neutral-950/95">
          <div className="mx-auto flex max-w-3xl items-center gap-3 px-4 py-3">
            <div className="min-w-0 flex-1">
              <p className="text-xs text-neutral-500">{count} item{count === 1 ? '' : 's'}</p>
              <p className="text-lg font-black">{tsh(total)}</p>
            </div>
            <button type="button" onClick={() => { setReview(true); window.scrollTo(0, 0) }} className="min-h-12 rounded-2xl bg-orange-600 px-5 text-base font-bold text-white hover:bg-orange-700">
              Review order
            </button>
          </div>
        </div>
      )}
    </>
  )
}

/* ---------- checking and sending ---------- */

function Review({ cart, setCart, total, onBack, onSent }: { cart: Line[]; setCart: (f: (c: Line[]) => Line[]) => void; total: number; onBack: () => void; onSent: (s: Sent) => void }) {
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const id = useRef<string | null>(null) // kept while retrying, so the same order is never sent twice

  const remove = (key: string) => setCart((c) => c.filter((l) => l.key !== key))
  const change = (key: string, by: number) => setCart((c) => c.flatMap((l) => (l.key !== key ? [l] : l.quantity + by <= 0 ? [] : [{ ...l, quantity: Math.min(l.request ? 50 : l.stock, l.quantity + by) }])))
  const asked = cart.filter((l) => l.request)
  useEffect(() => { id.current = null }, [cart])
  useEffect(() => { if (!cart.length) onBack() }, [cart.length, onBack])

  const sendIt = async () => {
    setBusy(true); setError(null)
    id.current ||= crypto.randomUUID()
    try {
      const r = await fetch('/api/store/order', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: id.current, name: name.trim(), items: cart.filter((l) => !l.request).map((l) => ({ productId: l.productId, optionId: l.optionId, quantity: l.quantity })), requests: asked.map((l) => ({ text: l.name, quantity: l.quantity })) }) })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(d.error || 'Could not send the order. Try again.')
      onSent({ reference: d.reference, code: d.code })
      window.scrollTo(0, 0)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not send the order. Try again.')
    } finally { setBusy(false) }
  }

  return (
    <div>
      <button type="button" onClick={onBack} className="mb-3 text-sm font-semibold text-orange-600">← Add more</button>
      <h1 className="text-xl font-black tracking-tight">Your order</h1>
      <ul className="mt-3 divide-y divide-neutral-100 rounded-2xl border border-neutral-200 bg-white dark:divide-neutral-800 dark:border-neutral-800 dark:bg-neutral-900">
        {cart.map((l) => (
          <li key={l.key} className="flex items-center gap-3 p-3">
            <div className="min-w-0 flex-1">
              <p className="line-clamp-2 text-sm font-semibold">{l.name}</p>
              {l.option && <p className="text-xs text-neutral-500">{l.option}</p>}
              {l.request ? <p className="text-xs font-semibold text-amber-700">Not on our list: the counter checks it and gives the price</p> : <p className="text-sm font-bold">{tsh(l.price * l.quantity)}</p>}
              <button type="button" onClick={() => remove(l.key)} aria-label={`Remove ${l.name}`}
                className="mt-1 inline-flex min-h-8 items-center gap-1 rounded-lg px-1 -ml-1 text-xs font-semibold text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40">
                <Trash2 className="h-3.5 w-3.5" /> Remove · Ondoa
              </button>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <button type="button" onClick={() => change(l.key, -1)} aria-label={`One less ${l.name}`} className="grid h-10 w-10 place-items-center rounded-xl border border-neutral-200 dark:border-neutral-700">{l.quantity === 1 ? <X className="h-4 w-4" /> : <Minus className="h-4 w-4" />}</button>
              <span className="w-8 text-center font-bold">{l.quantity}</span>
              <button type="button" onClick={() => change(l.key, 1)} disabled={!l.request && l.quantity >= l.stock} aria-label={`One more ${l.name}`} className="grid h-10 w-10 place-items-center rounded-xl border border-neutral-200 disabled:opacity-40 dark:border-neutral-700"><Plus className="h-4 w-4" /></button>
            </div>
          </li>
        ))}
      </ul>
      <div className="mt-3 flex items-center justify-between rounded-2xl bg-white p-4 text-lg font-black dark:bg-neutral-900"><span>Total · Jumla</span><span>{tsh(total)}{asked.length > 0 && <span className="block text-right text-xs font-semibold text-amber-700">+ {asked.length} to price at the counter</span>}</span></div>

      <label className="mt-4 block text-sm font-semibold">Your first name <span className="font-normal text-neutral-500">(optional, so we can call you)</span>
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoComplete="given-name" placeholder="e.g. Asha"
          className="mt-1 w-full rounded-2xl border border-neutral-200 bg-white px-4 py-3 text-base outline-none focus:border-orange-400 dark:border-neutral-800 dark:bg-neutral-900" />
      </label>
      {error && <p className="mt-3 rounded-xl bg-red-50 p-3 text-sm text-red-700" role="alert">{error}</p>}
      <button type="button" onClick={sendIt} disabled={busy}
        className="mt-4 flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl bg-orange-600 text-base font-bold text-white hover:bg-orange-700 disabled:opacity-60">
        {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Store className="h-5 w-5" />} Send to the counter · Tuma kaunta
      </button>
      <p className="mt-2 text-center text-xs text-neutral-500">Nothing is paid yet. Next you choose: pay by phone, or at the counter.</p>
    </div>
  )
}

/* ---------- after sending ---------- */

function SentOrder({ sent, onNew }: { sent: Sent; onNew: () => void }) {
  const [s, setS] = useState<Status | null>(null)
  const [gone, setGone] = useState(false)
  const load = useCallback(async () => {
    const r = await fetch(`/api/store/order?ref=${sent.reference}`, { cache: 'no-store' }).catch(() => null)
    if (r?.status === 404) { setGone(true); return }
    if (r?.ok) setS(await r.json())
  }, [sent.reference])
  useEffect(() => { // every 10 s while the customer looks at the screen
    const first = setTimeout(load, 0), t = setInterval(() => { if (document.visibilityState === 'visible') load() }, 10_000)
    const back = () => { if (document.visibilityState === 'visible') load() }
    document.addEventListener('visibilitychange', back)
    return () => { clearTimeout(first); clearInterval(t); document.removeEventListener('visibilitychange', back) }
  }, [load])

  if (gone || (s && (!s.today || s.status === 'removed'))) {
    return (
      <div className="py-12 text-center">
        <p className="text-lg font-bold">{s?.status === 'removed' ? `Order ${sent.code} was closed at the counter.` : 'This order is from an earlier day.'}</p>
        <button type="button" onClick={onNew} className="mt-4 min-h-12 rounded-2xl bg-orange-600 px-5 font-bold text-white">Start a new order</button>
      </div>
    )
  }

  const paid = s?.status === 'paid' || s?.status === 'done'
  return (
    <div>
      <div className={`rounded-3xl p-6 text-center ${paid ? 'bg-emerald-600 text-white' : 'bg-neutral-900 text-white dark:bg-white dark:text-neutral-900'}`}>
        <p className="text-sm font-semibold opacity-80">Your number · Namba yako</p>
        <p className="mt-1 text-6xl font-black tracking-tight">{sent.code}</p>
        <p className="mt-3 text-base font-semibold">
          {s?.status === 'done' ? 'Done. Thank you! · Asante!' : paid ? 'Paid. Show this number at the counter to collect.' : 'Show this number at the counter.'}
        </p>
      </div>

      {s && (
        <div className="mt-4 rounded-2xl border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-900">
          <ul className="space-y-1 text-sm">
            {s.items.map((i, k) => <li key={k} className="flex justify-between gap-3"><span className="min-w-0">{i.quantity} × {i.name}{i.option ? ` (${i.option})` : ''}</span><span className="shrink-0 font-semibold">{tsh(i.quantity * i.price)}</span></li>)}
            {s.requests.map((r, k) => <li key={`r${k}`} className="flex justify-between gap-3 text-amber-800"><span className="min-w-0">{r.quantity} × {r.text}</span><span className="shrink-0 text-xs font-semibold">price at counter</span></li>)}
          </ul>
          <p className="mt-2 flex justify-between border-t border-neutral-100 pt-2 text-lg font-black dark:border-neutral-800"><span>Total</span><span>{tsh(s.total)}</span></p>
          <p className={`mt-2 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold ${paid ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'}`}>
            {paid ? <><CheckCircle2 className="h-3.5 w-3.5" /> Paid · Imelipwa</> : 'Not paid yet · Bado haijalipwa'}
          </p>
        </div>
      )}

      {s?.status === 'waiting' && !s.requests.length && <PayByPhone reference={sent.reference} total={s.total} onPaid={load} />}
      {s?.status === 'waiting' && s.requests.length > 0 && (
        <p className="mt-4 rounded-2xl bg-amber-50 p-4 text-sm text-amber-900">Some items are not on our list. The counter checks them and gives you the final price; then pay at the counter (cash, mobile money or bank) or on your phone from the counter.</p>
      )}
      {s?.status === 'waiting' && (
        <div className="mt-3 rounded-2xl bg-white p-4 text-sm dark:bg-neutral-900">
          <p className="font-bold">{s.requests.length ? 'Pay at the counter · Lipa keshi' : 'Or pay at the counter · Au lipa keshi'}</p>
          <p className="mt-1 text-neutral-600 dark:text-neutral-400">Go to the counter and say <b>{sent.code}</b>. Pay with cash, mobile money or bank.</p>
        </div>
      )}
      {s?.status === 'done' && <button type="button" onClick={onNew} className="mt-4 min-h-12 w-full rounded-2xl bg-orange-600 font-bold text-white">Start a new order</button>}
    </div>
  )
}

function PayByPhone({ reference, total, onPaid }: { reference: string; total: number; onPaid: () => void }) {
  const [phone, setPhone] = useState('')
  const [state, setState] = useState<'idle' | 'sending' | 'waiting'>('idle')
  const [error, setError] = useState<string | null>(null)

  useEffect(() => { // while the customer approves on their phone, ask the payment service
    if (state !== 'waiting') return
    let n = 0
    const t = setInterval(async () => {
      n++
      const d = await fetch(`/api/payment/snippe?orderReference=${reference}`, { cache: 'no-store' }).then((r) => r.json()).catch(() => null)
      if (d?.paymentStatus === 'paid') { clearInterval(t); onPaid() }
      else if (d?.paymentStatus === 'failed' || n > 40) { clearInterval(t); setState('idle'); setError(d?.paymentStatus === 'failed' ? 'The payment did not go through. Try again, or pay at the counter.' : 'No answer from your phone yet. Try again, or pay at the counter.') }
    }, 4000)
    return () => clearInterval(t)
  }, [state, reference, onPaid])

  if (total < MIN_PAYMENT_TZS) return null // mobile money starts at TSh 500: pay at the counter

  const pay = async () => {
    if (!validPhone(phone)) { setError('Type your mobile money number, like 0712 345 678.'); return }
    setState('sending'); setError(null)
    try {
      const a = await fetch('/api/store/pay', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reference, phone }) })
      const ad = await a.json().catch(() => ({}))
      if (!a.ok) throw new Error(ad.error || 'Could not start the payment.')
      const b = await fetch('/api/payment/snippe', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ orderId: reference, amount: ad.total, customerDetails: { phone } }) })
      const bd = await b.json().catch(() => ({}))
      if (!b.ok || bd.success === false) throw new Error(bd.error || 'Could not send the payment request.')
      setState('waiting')
    } catch (e) {
      setState('idle'); setError(e instanceof Error ? e.message : 'Could not send the payment request.')
    }
  }

  return (
    <div className="mt-4 rounded-2xl border-2 border-orange-200 bg-white p-4 dark:border-orange-900 dark:bg-neutral-900">
      <p className="flex items-center gap-2 font-bold"><Smartphone className="h-5 w-5 text-orange-600" /> Pay now by phone · Lipa kwa simu</p>
      <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-400">M-Pesa, Airtel Money, Mixx by Yas or HaloPesa. You approve with your PIN on your phone.</p>
      {state === 'waiting' ? (
        <p className="mt-3 flex items-center gap-2 rounded-xl bg-orange-50 p-3 text-sm font-semibold text-orange-900 dark:bg-orange-950/40 dark:text-orange-200" role="status">
          <Loader2 className="h-4 w-4 shrink-0 animate-spin" /> Check your phone and enter your PIN to pay {tsh(total)}.
        </p>
      ) : (
        <div className="mt-3 flex gap-2">
          <input value={phone} onChange={(e) => { setPhone(e.target.value); setError(null) }} inputMode="tel" autoComplete="tel" placeholder="07…" aria-label="Mobile money number" maxLength={20}
            className="min-w-0 flex-1 rounded-xl border border-neutral-200 bg-white px-3 py-3 text-base outline-none focus:border-orange-400 dark:border-neutral-700 dark:bg-neutral-950" />
          <button type="button" onClick={pay} disabled={state === 'sending'} className="inline-flex min-h-12 shrink-0 items-center gap-2 rounded-xl bg-orange-600 px-4 font-bold text-white disabled:opacity-60">
            {state === 'sending' && <Loader2 className="h-4 w-4 animate-spin" />} Pay {tsh(total)}
          </button>
        </div>
      )}
      {error && <p className="mt-2 text-sm font-semibold text-red-600" role="alert">{error}</p>}
    </div>
  )
}
