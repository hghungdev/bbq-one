import { BBQ_ACCOUNT_ROWS_KEY, BBQ_DATA_OWNER_USER_ID_KEY, BBQ_FOREIGN_STASH_KEY } from '@/constants/storage'
import { LOCAL_STORAGE_KEYS } from '@/types/localFirst'
import type { LocalBookmark, LocalCalendarEvent, LocalFolder, LocalNote, LocalNoteBody } from '@/types/localFirst'

/** Ngăn cất phần chưa gửi của một tài khoản không còn đăng nhập trên máy này. */
export interface ForeignStash {
  stashedAt: string
  notes: LocalNote[]
  noteBodies: LocalNoteBody[]
  folders: LocalFolder[]
  bookmarks: LocalBookmark[]
  calendarEvents: LocalCalendarEvent[]
  /** A2: các hàng chưa gửi trong cache, theo khóa kho — bản đang dùng, gồm cả lần sửa hàng đã có trên máy chủ. */
  cached?: Record<string, CachedRow[]>
}
export type CachedRow = { id: string; updated_at: string; synced_at?: string | null }

/** Đọc CÙNG LƯỢT với hàng thì mới biết hàng đó của ai. */
export const STORE_OWNER_KEYS = [BBQ_DATA_OWNER_USER_ID_KEY, BBQ_ACCOUNT_ROWS_KEY]
/**
 * Kho đang mở là của ai: id tài khoản · '' = của lúc chưa đăng nhập (người trước đã thoát, phần của họ nằm trong ngăn) · undefined = máy chưa ai đăng nhập.
 * Kho do bản ≤ 2.5.1 để lại không có dấu: settleOldStore() ghi dấu trước khi có ai đọc. Chưa kịp thì tính là của người đăng nhập gần nhất.
 */
export const storeOwner = (stored: Record<string, unknown>): unknown => stored[BBQ_ACCOUNT_ROWS_KEY] ?? stored[BBQ_DATA_OWNER_USER_ID_KEY]

/** D3: người mà cửa sổ này đang mở kho cho; null = chưa đăng nhập, hoặc chưa dọn kho xong. Service worker không bao giờ đặt. */
let openedFor: string | null = null
export const storeOpenedFor = (): string | null => openedFor
export function setStoreOpenedFor(account: string | null): void {
  openedFor = account
}

export async function readStashMap(): Promise<Record<string, ForeignStash>> {
  const raw: unknown = (await chrome.storage.local.get(BBQ_FOREIGN_STASH_KEY))[BBQ_FOREIGN_STASH_KEY]
  return typeof raw === 'object' && raw !== null ? (raw as Record<string, ForeignStash>) : {}
}
export const emptyStash = (): ForeignStash => ({ stashedAt: new Date().toISOString(), notes: [], noteBodies: [], folders: [], bookmarks: [], calendarEvents: [] })

const PART: Record<string, 'notes' | 'noteBodies' | 'folders' | 'bookmarks' | 'calendarEvents'> = {
  [LOCAL_STORAGE_KEYS.notes]: 'notes',
  [LOCAL_STORAGE_KEYS.noteBodies]: 'noteBodies',
  [LOCAL_STORAGE_KEYS.folders]: 'folders',
  [LOCAL_STORAGE_KEYS.bookmarks]: 'bookmarks',
  [LOCAL_STORAGE_KEYS.calendarEvents]: 'calendarEvents',
}

/**
 * D3: cửa sổ khác vừa đăng xuất hoặc đổi người mà cửa sổ này chưa kịp biết → lượt ghi muộn của nó sửa ngăn của người cũ, không đụng kho đang mở (đã là của người khác).
 * H12: `account` = người mà việc này BẮT ĐẦU cho, chụp trước khi chờ mạng hay chờ khóa. Service worker không có `openedFor`, còn cửa sổ thì có thể đã buông nó trong lúc chờ.
 * Trả false = kho vẫn đúng của người đó, cứ ghi như thường. Gọi khi đang giữ LOCAL_STORE_LOCK.
 */
export async function changeLate<T>(key: string, fn: (rows: T[]) => T[], late: LateWrite = {}): Promise<boolean> {
  const part = PART[key]
  const account = late.account ?? openedFor
  if (account === null || !part) return false
  const now: unknown = (await chrome.storage.local.get(BBQ_ACCOUNT_ROWS_KEY))[BBQ_ACCOUNT_ROWS_KEY]
  if (typeof now !== 'string' || now === account) return false
  const all = await readStashMap()
  const before = all[account] ?? emptyStash()
  if (late.ifCached !== undefined && !Object.values(before.cached ?? {}).some((rows) => rows.some((r) => r.id === late.ifCached))) return true
  const rows = fn(before[part] as unknown as T[])
  if (rows.length > 0 || all[account]) await chrome.storage.local.set({ [BBQ_FOREIGN_STASH_KEY]: { ...all, [account]: { ...before, [part]: rows } } })
  return true
}
export interface LateWrite {
  /** null / bỏ trống: theo cửa sổ này (`openedFor`). */
  account?: string | null
  /** Chỉ ghi khi hàng có id này còn trong cache (của kho, hoặc của ngăn): vừa bị xóa thì không làm nó sống lại. */
  ifCached?: string
}
