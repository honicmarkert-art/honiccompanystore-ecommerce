'use client'

/**
 * "Have a list?" on the in-shop order page: a photo of a written list, a file (photo, PDF, text) or a voice
 * recording. The shop reads it with AI (/api/store/read) and matches each item to a shelf product; the customer
 * checks the result before anything is added. Items we do not list are added without a price, for the counter.
 */
import { useEffect, useRef, useState } from 'react'
import { Camera, FileText, Loader2, Mic, Square, Sparkles, X } from 'lucide-react'

type Option = { id: number; name: string; price: number; stock: number }
type Product = { id: number; name: string; image: string | null; price: number; stock: number; options: Option[] }
export type Line = { key: string; productId: number; optionId: number | null; name: string; option: string | null; price: number; quantity: number; stock: number; image: string | null; request?: boolean }
type Found = { text: string; quantity: number; product: Product | null; optionId: number | null }
type Row = Found & { on: boolean; option: string }

const tsh = (n: number) => `TSh ${Math.round(n).toLocaleString('en-US')}`
const MAX_BYTES = 3_200_000 // the request must stay under the server's 4.5 MB limit once encoded
const MAX_SECONDS = 90

const toBase64 = (b: Blob) => new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] || ''); r.onerror = () => no(r.error); r.readAsDataURL(b) })

/** Photos: smaller JPEG that still reads well (max 1600 px). Falls back to the original file. */
async function shrink(file: File): Promise<Blob> {
  if (!file.type.startsWith('image/')) return file
  try {
    const img = await createImageBitmap(file)
    const scale = Math.min(1, 1600 / Math.max(img.width, img.height))
    const c = document.createElement('canvas'); c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale)
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
    return await new Promise<Blob>((ok) => c.toBlob((b) => ok(b || file), 'image/jpeg', 0.85))
  } catch { return file }
}

export function ListCapture({ onAdd }: { onAdd: (lines: Line[]) => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [rows, setRows] = useState<Row[] | null>(null)
  const [recording, setRecording] = useState(0) // seconds; 0 = not recording
  const rec = useRef<MediaRecorder | null>(null)
  const photo = useRef<HTMLInputElement>(null)
  const file = useRef<HTMLInputElement>(null)

  useEffect(() => () => { rec.current?.stream.getTracks().forEach((t) => t.stop()) }, [])

  const read = async (blob: Blob, mimeType: string) => {
    setError(null); setRows(null)
    if (blob.size > MAX_BYTES) { setError('That file is too big. Send a smaller photo, a shorter PDF or a shorter recording.'); return }
    setBusy(true)
    try {
      const r = await fetch('/api/store/read', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mimeType, data: await toBase64(blob) }) })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(d.error || 'Could not read it. Try again.')
      const found = d.items as Found[]
      if (!found.length) { setError('No items found. Try a clearer photo, or speak slowly and name each item.'); return }
      setRows(found.map((f) => {
        const opt = f.product?.options.find((o) => o.id === f.optionId)
        const stock = f.product ? (opt ? opt.stock : f.product.options.length ? 1 : f.product.stock) : 1
        return { ...f, option: opt ? String(opt.id) : '', on: stock > 0 }
      }))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not read it. Try again.')
    } finally { setBusy(false) }
  }

  const pick = async (f: File | undefined) => {
    if (!f) return
    const blob = await shrink(f)
    const type = blob === f ? (f.type || (f.name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : f.name.toLowerCase().endsWith('.txt') ? 'text/plain' : '')) : 'image/jpeg'
    if (!type) { setError('Send a photo, a PDF or a text file. For Word or Excel files, take a photo of the screen or save it as PDF.'); return }
    void read(blob, type)
  }

  const startRecording = async () => {
    setError(null); setRows(null)
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const type = ['audio/webm', 'audio/mp4', 'audio/ogg'].find((t) => MediaRecorder.isTypeSupported(t)) || ''
      const r = new MediaRecorder(stream, type ? { mimeType: type, audioBitsPerSecond: 32000 } : undefined)
      const parts: Blob[] = []
      r.ondataavailable = (e) => { if (e.data.size) parts.push(e.data) }
      r.onstop = () => {
        stream.getTracks().forEach((t) => t.stop()); setRecording(0)
        const blob = new Blob(parts, { type: r.mimeType || type || 'audio/webm' })
        if (blob.size > 0) void read(blob, blob.type.split(';')[0])
      }
      rec.current = r; r.start(); setRecording(1)
    } catch {
      setError('Could not use the microphone. Allow it in your browser, or take a photo of your list.')
    }
  }
  useEffect(() => {
    if (!recording) return
    const t = setTimeout(() => { if (recording >= MAX_SECONDS) rec.current?.stop(); else setRecording((s) => (s ? s + 1 : 0)) }, 1000)
    return () => clearTimeout(t)
  }, [recording])

  const add = () => {
    if (!rows) return
    const lines: Line[] = []
    for (const r of rows.filter((x) => x.on)) {
      const p = r.product
      if (!p) { lines.push({ key: `ask-${r.text.toLowerCase()}`, productId: 0, optionId: null, name: r.text, option: null, price: 0, quantity: r.quantity, stock: 50, image: null, request: true }); continue }
      const o = p.options.find((x) => String(x.id) === r.option)
      if (p.options.length && !o) { setError(`Choose an option for ${p.name}.`); return }
      const stock = o ? o.stock : p.stock
      if (stock <= 0) continue
      lines.push({ key: `${p.id}-${o?.id ?? 0}`, productId: p.id, optionId: o?.id ?? null, name: p.name, option: o?.name ?? null, price: o ? o.price : p.price, quantity: Math.min(stock, r.quantity), stock, image: p.image })
    }
    onAdd(lines); setRows(null); setError(null)
  }
  const edit = (k: number, patch: Partial<Row>) => setRows((rs) => rs && rs.map((r, i) => (i === k ? { ...r, ...patch } : r)))

  return (
    <div className="mb-4 rounded-2xl border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-900">
      <p className="flex items-center gap-2 font-bold"><Sparkles className="h-5 w-5 text-orange-600" /> Have a list? · Una orodha?</p>
      <p className="mt-0.5 text-sm text-neutral-500">Your project parts list: take a photo of it, send a file, or say what you need. We find the components for you.</p>
      <div className="mt-3 grid grid-cols-3 gap-2">
        <button type="button" disabled={busy || !!recording} onClick={() => photo.current?.click()} className="flex min-h-16 flex-col items-center justify-center gap-1 rounded-xl bg-orange-50 text-xs font-bold text-orange-800 hover:bg-orange-100 disabled:opacity-50 dark:bg-orange-950/40 dark:text-orange-200"><Camera className="h-5 w-5" /> Photo</button>
        <button type="button" disabled={busy || !!recording} onClick={() => file.current?.click()} className="flex min-h-16 flex-col items-center justify-center gap-1 rounded-xl bg-orange-50 text-xs font-bold text-orange-800 hover:bg-orange-100 disabled:opacity-50 dark:bg-orange-950/40 dark:text-orange-200"><FileText className="h-5 w-5" /> File</button>
        {recording ? (
          <button type="button" onClick={() => rec.current?.stop()} className="flex min-h-16 flex-col items-center justify-center gap-1 rounded-xl bg-red-600 text-xs font-bold text-white"><Square className="h-5 w-5" /> Stop · {recording}s</button>
        ) : (
          <button type="button" disabled={busy} onClick={startRecording} className="flex min-h-16 flex-col items-center justify-center gap-1 rounded-xl bg-orange-50 text-xs font-bold text-orange-800 hover:bg-orange-100 disabled:opacity-50 dark:bg-orange-950/40 dark:text-orange-200"><Mic className="h-5 w-5" /> Voice</button>
        )}
      </div>
      <input ref={photo} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = '' }} />
      <input ref={file} type="file" accept="image/*,application/pdf,text/plain,.pdf,.txt" className="hidden" onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = '' }} />
      {recording > 0 && <p className="mt-2 text-sm text-red-600" role="status">Recording… name each item and how many. Press Stop when done (max {MAX_SECONDS} s).</p>}
      {busy && <p className="mt-3 flex items-center gap-2 text-sm font-semibold text-orange-700" role="status"><Loader2 className="h-4 w-4 animate-spin" /> Reading your list…</p>}
      {error && <p className="mt-2 text-sm font-semibold text-red-600" role="alert">{error}</p>}

      {rows && (
        <div className="mt-3 border-t border-neutral-100 pt-3 dark:border-neutral-800">
          <div className="mb-2 flex items-center justify-between"><p className="text-sm font-bold">We found {rows.length} item{rows.length === 1 ? '' : 's'}. Check them:</p><button type="button" onClick={() => setRows(null)} aria-label="Close" className="rounded-lg p-1 text-neutral-400"><X className="h-4 w-4" /></button></div>
          <ul className="space-y-2">
            {rows.map((r, k) => {
              const p = r.product
              const o = p?.options.find((x) => String(x.id) === r.option)
              const stock = p ? (o ? o.stock : p.options.length ? p.options.reduce((n, x) => n + x.stock, 0) : p.stock) : 1
              const out = !!p && stock <= 0
              return (
                <li key={k} className={`rounded-xl p-2.5 ring-1 ring-inset ${r.on ? 'ring-orange-300' : 'ring-neutral-200 opacity-70 dark:ring-neutral-700'}`}>
                  <label className="flex items-start gap-2.5">
                    <input type="checkbox" checked={r.on} disabled={out} onChange={(e) => edit(k, { on: e.target.checked })} className="mt-1 h-5 w-5 shrink-0 accent-orange-600" />
                    <span className="min-w-0 flex-1 text-sm">
                      <span className="block text-xs text-neutral-500">You asked: “{r.text}”</span>
                      {p ? <><span className="block font-semibold">{p.name}</span><span className="text-neutral-600 dark:text-neutral-400">{tsh(o ? o.price : p.price)}{out ? ' · out of stock' : ''}</span></>
                        : <span className="block font-semibold text-amber-700">Not on our list. The counter checks it and gives the price.</span>}
                    </span>
                    <input inputMode="numeric" value={r.quantity} aria-label="How many" onChange={(e) => edit(k, { quantity: Math.min(50, Math.max(1, Number(e.target.value.replace(/\D/g, '')) || 1)) })}
                      className="w-12 shrink-0 rounded-lg border border-neutral-200 bg-white py-1.5 text-center text-sm font-bold dark:border-neutral-700 dark:bg-neutral-950" />
                  </label>
                  {p && p.options.length > 0 && (
                    <select value={r.option} onChange={(e) => edit(k, { option: e.target.value, on: true })} aria-label={`Option for ${p.name}`} className="mt-2 w-full rounded-lg border border-neutral-200 bg-white px-2 py-2 text-sm dark:border-neutral-700 dark:bg-neutral-950">
                      <option value="">Choose an option…</option>
                      {p.options.map((x) => <option key={x.id} value={x.id} disabled={x.stock <= 0}>{x.name} · {tsh(x.price)}{x.stock <= 0 ? ' · out' : ''}</option>)}
                    </select>
                  )}
                </li>
              )
            })}
          </ul>
          <button type="button" onClick={add} disabled={!rows.some((r) => r.on)} className="mt-3 min-h-12 w-full rounded-xl bg-orange-600 font-bold text-white disabled:opacity-50">
            Add {rows.filter((r) => r.on).length} to my order
          </button>
        </div>
      )}
    </div>
  )
}
