import type { Note, NoteBody } from '@/types'

/**
 * C13: chèn khoảng trắng sau thẻ đóng khối / `<br>` — `textContent` ghép các khối liền nhau không cách
 * ("…boxes.</p><pre>export" → "…boxes.export"). Chữ `</p>` trong code đã escape (`&lt;/p&gt;`) nên không khớp.
 */
export function spaceBlockBoundaries(html: string): string {
  return html.replace(/<\/(?:p|div|li|pre|blockquote|h[1-6]|tr|td|th)\s*>|<br\s*\/?>/gi, '$& ')
}

const bareText = (html: string): string => spaceBlockBoundaries(html).replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim()
const BLOCK_END_RE = /<\/(?:p|div|li|pre|blockquote|h[1-6]|tr|td|th)\s*>|<br\s*\/?>/i
/** Q3: từng đoạn của bản cũ đều còn nguyên, đúng thứ tự, trong bản mới (chèn thêm đoạn ở giữa cũng được) → ghi đè không mất chữ nào. */
export function textCovers(next: string, old: string): boolean {
  const all = bareText(next)
  let from = 0
  for (const block of old.split(BLOCK_END_RE)) {
    const text = bareText(block)
    if (text === '') continue
    const at = all.indexOf(text, from)
    if (at === -1) return false
    from = at + text.length
  }
  return true
}

let inertDoc: Document | null = null

/**
 * SEC-6: phần tử thuộc tài liệu TRƠ (`createHTMLDocument` — không gắn cửa sổ): gán `innerHTML` không tải ảnh / iframe,
 * không chạy gì. Phần tử của `document` đang mở thì `<img src=…>` tự tải dù không hiển thị (lộ IP, theo dõi).
 * Không có `document.implementation` (document giả trong test) → về `document` như cũ.
 */
export function inertElement(): HTMLElement {
  if (typeof document.implementation?.createHTMLDocument === 'function') {
    inertDoc ??= document.implementation.createHTMLDocument('')
    return inertDoc.createElement('div')
  }
  return document.createElement('div')
}

/** Plain text từ HTML (dùng trong extension, có document). */
export function plainTextFromHtml(html: string): string {
  if (typeof document === 'undefined') return ''
  const div = inertElement()
  div.innerHTML = spaceBlockBoundaries(html)
  return (div.textContent ?? '').replace(/\s+/g, ' ').trim()
}

/**
 * P3: plain text của một body, nhớ theo chính object body (`WeakMap` — body bị thay / xóa thì tự giải phóng).
 * Danh sách / kết quả tìm gọi lại liên tục mà không dựng DOM lại; content đổi tại chỗ → tính lại.
 */
const bodyPlainCache = new WeakMap<object, { html: string; text: string; lower?: string }>()

function bodyPlainEntry(body: Pick<NoteBody, 'content'>): { html: string; text: string; lower?: string } {
  const hit = bodyPlainCache.get(body)
  if (hit && hit.html === body.content) return hit
  const entry = { html: body.content, text: plainTextFromHtml(body.content) }
  bodyPlainCache.set(body, entry)
  return entry
}

export function bodyPlainText(body: Pick<NoteBody, 'content'>): string {
  return bodyPlainEntry(body).text
}

/** P4: plain text chữ thường để tìm — nhớ cùng chỗ (bodyPlainCache), không lowercase lại mỗi lần gõ. */
export function bodySearchText(body: Pick<NoteBody, 'content'>): string {
  const entry = bodyPlainEntry(body)
  entry.lower ??= entry.text.toLowerCase()
  return entry.lower
}

/** Plain text cho clipboard — giữ xuống dòng từ block (innerText). */
export function htmlToClipboardPlain(html: string): string {
  if (typeof document === 'undefined') return ''
  const div = inertElement()
  div.innerHTML = html
  return (div.innerText ?? div.textContent ?? '').trim()
}

/** Dòng đầu của plain text (không xuống dòng trong chuỗi đã gộp space). */
export function firstLinePreview(text: string, maxLen = 80): string {
  const raw = text.trim()
  if (!raw) return ''
  const line = raw.split(/\n/)[0]?.trim() ?? ''
  return line.slice(0, maxLen)
}

/** U42: khối đầu tiên có chữ (đoạn, mục danh sách, dòng code) — nhãn của một phần nội dung, không ghép cả bài. */
export function firstBlockText(html: string): string {
  for (const block of html.split(/<\/(?:p|div|li|pre|blockquote|h[1-6])\s*>|<br\s*\/?>/i)) {
    for (const line of /<pre[\s>]/i.test(block) ? block.split('\n') : [block]) {
      const text = plainTextFromHtml(line)
      if (text) return text
    }
  }
  return ''
}

/** Nhãn trong list: title nếu có, không thì preview từ body đầu tiên. */
export function noteListLabel(
  note: Note,
  bodies?: readonly NoteBody[],
  emptyLabel = 'UNTITLED_',
): string {
  const t = note.title.trim()
  if (t) return t
  const firstBody = bodies
    ?.slice()
    .sort((a, b) => a.position - b.position)[0]
  const plain = firstBody ? bodyPlainText(firstBody) : ''
  const first = firstLinePreview(plain, 80)
  return first || emptyLabel
}

/** Kết quả search global (một dòng cũ): `Folder > tên note`. */
export function noteSearchPathLine(
  folderName: string | null,
  noteLabel: string,
): string {
  const folder = folderName?.trim() ? folderName.trim() : '—'
  return `${folder} > ${noteLabel}`
}

/** Escape text for safe insertion into HTML (except we wrap in mark). */
export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** Wrap occurrences of query in <mark class="search-hit"> (query already trimmed). */
export function highlightQueryHtml(text: string, query: string): string {
  const q = query.trim()
  if (!q) return escapeHtml(text)
  const escaped = escapeHtml(text)
  const re = new RegExp(`(${escapeRegExp(q)})`, 'gi')
  return escaped.replace(re, '<mark class="search-hit">$1</mark>')
}

/**
 * Đoạn preview nội dung note (plain) quanh chỗ khớp query — dùng list kết quả search.
 * Không khớp trong body (vd. chỉ trùng title) → dòng đầu của body.
 */
export function searchBodySnippetPlain(
  bodies: readonly NoteBody[],
  query: string,
  maxLen = 160,
): string {
  const q = query.trim()
  const ordered = bodies.slice().sort((a, b) => a.position - b.position)
  const collapsed = ordered
    .map((b) => bodyPlainText(b))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!collapsed) return ''

  if (!q) {
    return firstLinePreview(collapsed, maxLen)
  }

  const lower = collapsed.toLowerCase()
  const idx = lower.indexOf(q.toLowerCase())
  if (idx === -1) {
    return firstLinePreview(collapsed, maxLen)
  }

  const padBefore = 42
  const padAfter = Math.max(48, maxLen - padBefore)
  let start = Math.max(0, idx - padBefore)
  let end = Math.min(collapsed.length, idx + q.length + padAfter)
  if (end - start > maxLen + 24) {
    end = start + maxLen
  }
  let s = collapsed.slice(start, end).trim()
  if (start > 0) s = '…' + s
  if (end < collapsed.length) s = s + '…'
  return s
}
