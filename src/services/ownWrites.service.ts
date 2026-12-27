import { BBQ_OWN_WRITES_KEY } from '@/constants/storage'
import { DRAFT_OWNER } from '@/services/noteDraft.service'
import { OWN_WRITES_LOCK, withWebLock } from '@/utils/webLock'

/**
 * R1: sổ các lượt ghi gần nhất mà MÁY NÀY đã gửi lên máy chủ. Popup đóng hoặc mạng rớt ngay sau khi gửi thì không nhận được trả lời, nhưng máy chủ có
 * thể đã nhận. Lần đẩy sau thấy giờ trên máy chủ khác: tra sổ → đúng là chữ của mình thì ghi tiếp, không phải "hai nơi cùng sửa".
 * Chỉ giữ dấu vân tay (SHA-256) của thứ đã gửi — không giữ chữ; tài khoản / thư mục mã hóa thì là dấu của bản mã.
 */
export interface OwnWrite {
  id: string
  print: string
  /** Lúc sửa, theo đồng hồ máy này (cùng thang với `updated_at` của hàng chưa đồng bộ). */
  at: string
  /** Cửa sổ đã gửi. */
  by: string
  /** Lúc gửi (ms). */
  sent: number
  /** T2: giờ máy chủ trả về cho lượt này. Chưa có = chưa nghe trả lời, máy chủ có thể đã nhận hoặc chưa. */
  got?: string
  /** T2: đã có lượt sau được máy chủ nhận → bản này không còn là bản mới nhất trên máy chủ. */
  old?: true
  /** T8: không phải lượt gửi — là bản của máy chủ mà người dùng bắt đầu sửa từ đó. */
  base?: true
}
export const NOTE_COLUMNS = ['title', 'folder_id', 'tags'] as const
const PER_ROW = 6
/** T6: sổ chia 64 ngăn theo id hàng, mỗi lượt chỉ đọc–ghi một ngăn. Mỗi ngăn luôn giữ chừng này lượt mới nhất, trong ngày thì nhiều hơn (lần đăng nhập đầu). */
const SHARDS = 64
const KEEP = 24
const KEEP_TODAY = 400
const DAY_MS = 86_400_000

const shardKey = (n: number): string => `${BBQ_OWN_WRITES_KEY}:${n}`
export const OWN_WRITES_KEYS: readonly string[] = Array.from({ length: SHARDS }, (_, n) => shardKey(n))
function keyOf(id: string): string {
  let h = 0
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0
  return shardKey((h >>> 0) % SHARDS)
}

const tagOf = (owner: string): string => owner.slice(0, 8)
export const sameInstant = (a: string | undefined, b: string): boolean => a !== undefined && new Date(a).getTime() === new Date(b).getTime()

export async function printOf(values: readonly unknown[]): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(values.map((v) => v ?? null)))
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  return Array.from(hash.subarray(0, 16), (b) => b.toString(16).padStart(2, '0')).join('')
}

async function readShard(id: string): Promise<OwnWrite[]> {
  const key = keyOf(id)
  const raw = (await chrome.storage.local.get(key))[key]
  return Array.isArray(raw) ? (raw as OwnWrite[]) : []
}

/** Ghi sổ hỏng thì mọi việc vẫn đi tiếp — cùng lắm sau này hỏi người dùng thêm một lần. */
async function edit(id: string, change: (rows: OwnWrite[]) => OwnWrite[]): Promise<void> {
  try {
    await withWebLock(`${OWN_WRITES_LOCK}:${keyOf(id)}`, async () => {
      const all = await readShard(id)
      const next = [...change(all.filter((w) => w.id === id)).slice(0, PER_ROW), ...all.filter((w) => w.id !== id)]
      const now = Date.now()
      await chrome.storage.local.set({ [keyOf(id)]: next.filter((w, i) => i < KEEP || (i < KEEP_TODAY && now - w.sent < DAY_MS)) })
    })
  } catch (e) {
    console.warn('[BBQOne] Own-write book not updated:', e)
  }
}

/** Gọi TRƯỚC khi gửi. Trả dấu vân tay để báo kết quả lượt gửi (`confirmWrite` / `forgetWrite`). */
export async function rememberWrite(id: string, values: readonly unknown[], at: string): Promise<string> {
  const print = await printOf(values).catch(() => '')
  await edit(id, (rows) => {
    const again = rows.find((w) => w.print === print && !w.base)
    return [{ id, print, at: again && new Date(again.at) > new Date(at) ? again.at : at, by: tagOf(DRAFT_OWNER), sent: Date.now() }, ...rows.filter((w) => w !== again)]
  })
  return print
}

/** Máy chủ đã nhận, trả về giờ `got` → mọi lượt gửi trước đó của hàng này không còn là bản mới nhất nữa. */
export function confirmWrite(id: string, print: string, got: string): Promise<void> {
  return edit(id, (rows) => {
    const mine = rows.find((w) => w.print === print && !w.base)
    if (!mine) return rows
    return rows
      .filter((w) => !w.base || w.sent > mine.sent)
      .map((w) => (w === mine ? { ...w, got } : w.sent <= mine.sent ? { ...w, old: true as const } : w))
  })
}

/** Máy chủ từ chối hẳn → lượt này chưa từng tới nơi. */
export const forgetWrite = (id: string, print: string): Promise<void> => edit(id, (rows) => rows.filter((w) => w.print !== print || w.base))

/**
 * T8: ghi chú đang đúng bản máy chủ sắp thành "bản sửa chưa gửi" → ghi dấu của bản đó, để sau này biết máy khác có đổi tên / thư mục của nó không.
 * Lượt gửi mà máy chủ nhận từ bản này trở đi vẫn giữ (tài khoản mã hóa: bản mã trên máy chủ là của lượt gửi đó, bản mã trên đĩa có thể đã mã hóa lại).
 */
export async function rememberNoteBase(row: { id: string; updated_at: string } & Record<(typeof NOTE_COLUMNS)[number], unknown>): Promise<void> {
  const print = await printOf(NOTE_COLUMNS.map((c) => row[c])).catch(() => '')
  if (!print) return
  await edit(row.id, (rows) => [
    { id: row.id, print, at: row.updated_at, by: tagOf(DRAFT_OWNER), sent: Date.now(), got: row.updated_at, base: true },
    ...rows.filter((w) => !w.base && (w.got === undefined || new Date(w.got) >= new Date(row.updated_at))),
  ])
}

export async function readWrites(id: string): Promise<OwnWrite[]> {
  try {
    return (await readShard(id)).filter((w) => w.id === id)
  } catch {
    return []
  }
}

/**
 * Bản này trên máy chủ, mang giờ `at`, là do máy này gửi? T2: chưa nghe trả lời thì chỉ so được nội dung; đã nghe trả lời thì giờ phải đúng là giờ đó — cùng nội
 * dung mà giờ khác là nơi khác vừa đặt lại.
 */
export const isOwn = (w: OwnWrite, print: string, at: string): boolean => !w.base && w.print === print && (w.got === undefined ? !w.old : sameInstant(w.got, at))

export const sentByWindow = (write: OwnWrite | undefined, owner: string | undefined): boolean => !!write && !!owner && write.by === tagOf(owner)
