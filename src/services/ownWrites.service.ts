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
}
const PER_ROW = 6
/** Luôn giữ chừng này lượt mới nhất; trong ngày thì giữ nhiều hơn — lần đăng nhập đầu có thể đẩy một lúc cả nghìn ghi chú. */
const KEEP = 200
const KEEP_TODAY = 3000
const DAY_MS = 86_400_000

const tagOf = (owner: string): string => owner.slice(0, 8)

async function printOf(values: readonly unknown[]): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(values.map((v) => v ?? null)))
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  return Array.from(hash.subarray(0, 16), (b) => b.toString(16).padStart(2, '0')).join('')
}

async function readBook(): Promise<OwnWrite[]> {
  const raw = (await chrome.storage.local.get(BBQ_OWN_WRITES_KEY))[BBQ_OWN_WRITES_KEY]
  return Array.isArray(raw) ? (raw as OwnWrite[]) : []
}

/** Gọi TRƯỚC khi gửi. Ghi sổ hỏng thì vẫn gửi — cùng lắm sau này hỏi người dùng thêm một lần. */
export async function rememberWrite(id: string, values: readonly unknown[], at: string): Promise<void> {
  try {
    const print = await printOf(values)
    await withWebLock(OWN_WRITES_LOCK, async () => {
      const book = await readBook()
      const again = book.find((w) => w.id === id && w.print === print)
      const entry: OwnWrite = { id, print, at: again && new Date(again.at) > new Date(at) ? again.at : at, by: tagOf(DRAFT_OWNER), sent: Date.now() }
      let ofRow = 0
      const next = [entry, ...book.filter((w) => w !== again)].filter((w) => w.id !== id || ++ofRow <= PER_ROW)
      await chrome.storage.local.set({ [BBQ_OWN_WRITES_KEY]: next.filter((w, i) => i < KEEP || (i < KEEP_TODAY && entry.sent - w.sent < DAY_MS)) })
    })
  } catch (e) {
    console.warn('[BBQOne] Own-write book not updated:', e)
  }
}

/** Đúng những giá trị này là do máy này gửi? */
export async function findOwnWrite(id: string, values: readonly unknown[]): Promise<OwnWrite | null> {
  try {
    const mine = (await readBook()).filter((w) => w.id === id)
    if (mine.length === 0) return null
    const print = await printOf(values)
    return mine.find((w) => w.print === print) ?? null
  } catch {
    return null
  }
}

export const sentByWindow = (write: OwnWrite | null, owner: string | undefined): boolean => !!write && !!owner && write.by === tagOf(owner)
