/**
 * Reads an uploaded document for "Shop from your list" (server only).
 *  - Excel (.xlsx/.xlsm), Word (.docx), PowerPoint (.pptx), OpenDocument (.ods/.odt/.odp): unzipped here
 *    with Node's zlib and turned into plain text (rows as tab-separated lines)
 *  - CSV / TXT / TSV / JSON / Markdown / HTML / anything that is text: read as text
 *  - PDF and pictures (JPG, PNG, WebP, HEIC, GIF): passed to the AI as they are (it reads them itself)
 * Old binary Office files (.xls, .doc) can't be read here: the shopper is asked to save them as .xlsx/.docx
 * or send a photo.
 */
import { inflateRawSync } from 'node:zlib'

export type DocInput =
  | { kind: 'text'; text: string; label: string }
  | { kind: 'file'; mimeType: string; data: string; label: string }

export class DocError extends Error {}

const MAX_TEXT = 30_000 // characters sent to the AI
const MAX_UNZIPPED = 25 * 1024 * 1024 // per zip entry (zip-bomb guard)

// ---------------------------------------------------------------- zip

type ZipEntry = { name: string; method: number; compSize: number; offset: number }

function zipEntries(buf: Buffer): ZipEntry[] {
  // End Of Central Directory record: last 22..65557 bytes
  let eocd = -1
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65_557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break }
  }
  if (eocd < 0) throw new DocError('This file looks damaged.')
  const count = buf.readUInt16LE(eocd + 10)
  let at = buf.readUInt32LE(eocd + 16)
  const out: ZipEntry[] = []
  for (let n = 0; n < count && at + 46 <= buf.length; n++) {
    if (buf.readUInt32LE(at) !== 0x02014b50) break
    const method = buf.readUInt16LE(at + 10)
    const compSize = buf.readUInt32LE(at + 20)
    const nameLen = buf.readUInt16LE(at + 28)
    const extraLen = buf.readUInt16LE(at + 30)
    const commentLen = buf.readUInt16LE(at + 32)
    const offset = buf.readUInt32LE(at + 42)
    out.push({ name: buf.toString('utf8', at + 46, at + 46 + nameLen), method, compSize, offset })
    at += 46 + nameLen + extraLen + commentLen
  }
  return out
}

function zipRead(buf: Buffer, e: ZipEntry): string {
  const at = e.offset
  if (buf.readUInt32LE(at) !== 0x04034b50) throw new DocError('This file looks damaged.')
  const start = at + 30 + buf.readUInt16LE(at + 26) + buf.readUInt16LE(at + 28)
  const raw = buf.subarray(start, start + e.compSize)
  if (e.method === 0) return raw.toString('utf8')
  if (e.method === 8) return inflateRawSync(raw, { maxOutputLength: MAX_UNZIPPED }).toString('utf8')
  throw new DocError('This file uses a format we cannot open.')
}

// ---------------------------------------------------------------- xml helpers

const decode = (s: string) => s
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
  .replace(/&amp;/g, '&')
const stripTags = (s: string) => decode(s.replace(/<[^>]+>/g, ''))
const natural = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true })

/** Excel: shared strings + the first sheets, one line per row, cells separated by tabs. */
function xlsxText(buf: Buffer, entries: ZipEntry[]): string {
  const byName = new Map(entries.map((e) => [e.name, e]))
  const shared: string[] = []
  const ss = byName.get('xl/sharedStrings.xml')
  if (ss) for (const m of zipRead(buf, ss).matchAll(/<si>([\s\S]*?)<\/si>/g)) shared.push(stripTags(m[1].replace(/<rPh[\s\S]*?<\/rPh>/g, '')))
  const sheets = entries.filter((e) => /^xl\/worksheets\/sheet\d+\.xml$/.test(e.name)).sort((a, b) => natural(a.name, b.name)).slice(0, 5)
  const lines: string[] = []
  for (const sh of sheets) {
    const xml = zipRead(buf, sh)
    for (const row of xml.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
      const cells: string[] = []
      for (const c of row[1].matchAll(/<c([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const attrs = c[1] || ''
        const body = c[2] || ''
        const type = (attrs.match(/\bt="([^"]+)"/) || [])[1]
        const v = (body.match(/<v>([\s\S]*?)<\/v>/) || [])[1]
        let text = ''
        if (type === 's' && v != null) text = shared[Number(v)] ?? ''
        else if (type === 'inlineStr') text = stripTags(body)
        else if (v != null) text = decode(v)
        cells.push(text.replace(/\s+/g, ' ').trim())
      }
      while (cells.length && !cells[cells.length - 1]) cells.pop()
      if (cells.some(Boolean)) lines.push(cells.join('\t'))
      if (lines.length >= 1500) break
    }
    lines.push('')
  }
  return lines.join('\n')
}

/** Word / PowerPoint / OpenDocument: paragraphs as lines, table cells separated by " | ". */
function xmlDocText(xml: string): string {
  return stripTags(
    xml
      .replace(/<w:tab\/>|<text:tab\/>/g, '\t')
      .replace(/<\/w:tc>|<\/table:table-cell>/g, ' | ')
      .replace(/<\/w:p>|<\/a:p>|<\/text:p>|<\/text:h>|<\/w:tr>|<\/table:table-row>|<w:br\/>|<text:line-break\/>/g, '\n'),
  ).replace(/[ \t]*\|\s*\n/g, '\n').replace(/\n{3,}/g, '\n\n')
}

function officeText(buf: Buffer, ext: string): string {
  const entries = zipEntries(buf)
  const names = new Set(entries.map((e) => e.name))
  const get = (n: string) => entries.find((e) => e.name === n)
  if (names.has('xl/workbook.xml')) return xlsxText(buf, entries)
  if (names.has('word/document.xml')) return xmlDocText(zipRead(buf, get('word/document.xml')!))
  if (entries.some((e) => /^ppt\/slides\/slide\d+\.xml$/.test(e.name))) {
    return entries.filter((e) => /^ppt\/slides\/slide\d+\.xml$/.test(e.name)).sort((a, b) => natural(a.name, b.name)).map((e) => xmlDocText(zipRead(buf, e))).join('\n')
  }
  if (names.has('content.xml')) return xmlDocText(zipRead(buf, get('content.xml')!)) // .ods / .odt / .odp
  throw new DocError(`We could not find a list inside this .${ext} file.`)
}

// ---------------------------------------------------------------- entry

const IMAGE_TYPES: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', heic: 'image/heic', heif: 'image/heif', bmp: 'image/bmp' }
const ZIP_TYPES = new Set(['xlsx', 'xlsm', 'docx', 'docm', 'pptx', 'ods', 'odt', 'odp'])

/** True when the bytes look like text (no NUL bytes, mostly printable). */
function looksLikeText(buf: Buffer) {
  const sample = buf.subarray(0, 4096)
  if (sample.includes(0)) return false
  let bad = 0
  for (const b of sample) if (b < 9 || (b > 13 && b < 32)) bad++
  return bad < sample.length * 0.02
}

export function readDocument(buf: Buffer, fileName: string, mime: string): DocInput {
  const ext = (fileName.split('.').pop() || '').toLowerCase()
  const label = fileName.slice(0, 120)
  const isZip = buf.length > 4 && buf.readUInt32LE(0) === 0x04034b50
  const isPdf = buf.subarray(0, 5).toString('latin1') === '%PDF-'

  if (isPdf || ext === 'pdf' || mime === 'application/pdf') {
    if (!isPdf) throw new DocError('This PDF looks damaged.')
    return { kind: 'file', mimeType: 'application/pdf', data: buf.toString('base64'), label }
  }
  const imageMime = mime.startsWith('image/') ? mime : IMAGE_TYPES[ext]
  if (imageMime) return { kind: 'file', mimeType: imageMime === 'image/jpg' ? 'image/jpeg' : imageMime, data: buf.toString('base64'), label }
  if (isZip || ZIP_TYPES.has(ext)) {
    const text = officeText(buf, ext || 'zip').trim()
    if (!text) throw new DocError('This file looks empty.')
    return { kind: 'text', text: text.slice(0, MAX_TEXT), label }
  }
  if (ext === 'xls' || ext === 'doc' || ext === 'ppt') {
    throw new DocError(`Old .${ext} files can't be read. Save it as .${ext}x (File › Save as) or send a photo of the list.`)
  }
  if (looksLikeText(buf)) {
    let text = buf.toString('utf8').replace(/^﻿/, '')
    if (ext === 'html' || ext === 'htm' || /^\s*<(!doctype|html)/i.test(text)) text = stripTags(text.replace(/<(script|style)[\s\S]*?<\/\1>/gi, '').replace(/<\/(p|div|tr|li|h\d)>|<br\s*\/?>/gi, '\n').replace(/<\/t[dh]>/gi, '\t'))
    text = text.trim()
    if (!text) throw new DocError('This file looks empty.')
    return { kind: 'text', text: text.slice(0, MAX_TEXT), label }
  }
  throw new DocError('We could not read this file. Try Excel, CSV, PDF, Word, a text file or a photo of the list.')
}
