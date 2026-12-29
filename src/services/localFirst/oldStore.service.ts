import { CALENDAR_EVENTS_CACHE_KEY } from '@/constants/calendar'
import { BBQ_ACCOUNT_ROWS_KEY, BBQ_AUTH_LOGGED_IN_KEY, BBQ_DATA_OWNER_USER_ID_KEY, BBQ_FOREIGN_STASH_KEY, BBQ_OLD_ROWS_KEY, FOLDERS_CACHE_KEY, NOTE_BODIES_CACHE_KEY, NOTES_CACHE_KEY } from '@/constants/storage'
import { rememberFormerSalts } from '@/services/formerSalts.service'
import { LOCAL_STORAGE_KEYS } from '@/types/localFirst'
import type { LocalBookmark, LocalCalendarEvent, LocalFolder, LocalNote, LocalNoteBody } from '@/types/localFirst'
import { OLD_ROWS_OWNER, renameConflictOwner } from '@/utils/syncConflict'
import { CALENDAR_CACHE_LOCK, LOCAL_STORE_LOCK, NOTES_CACHE_LOCK, withWebLock } from '@/utils/webLock'
import { CACHED_KEYS, countRows, hasRows, joinStash, notSynced, unsentRow, writesToReturn } from './dataOwner.service'
import { emptyStash, readStashMap, type CachedRow, type ForeignStash } from './foreignStash'

/**
 * QC10: phần chưa gửi có từ trước khi app biết ghi kho là của ai (≤ 2.5.1), lúc đó đã đăng xuất, và không có gì cho biết ai viết. Cất riêng, không xóa, không hiện, không gửi.
 * `last`: tài khoản dùng kho này gần nhất — người duy nhất được hỏi có lấy về không.
 */
interface OldRows extends ForeignStash {
  last: string
  /** Người đã bấm × ở dòng báo ('' = lúc chưa đăng nhập). */
  hiddenFor?: string[]
}
type Row = CachedRow & { user_id?: string; folder_id?: string | null; note_id?: string }

const KEYS = LOCAL_STORAGE_KEYS
const WAITING = [KEYS.notes, KEYS.noteBodies, KEYS.folders, KEYS.bookmarks, KEYS.calendarEvents]
/** Cùng thứ tự với settleDataOwner: không lượt ghi nào chen vào giữa. */
const alone = <T>(fn: () => Promise<T>): Promise<T> => withWebLock(NOTES_CACHE_LOCK, () => withWebLock(CALENDAR_CACHE_LOCK, () => withWebLock(LOCAL_STORE_LOCK, fn)))

/**
 * Ngay sau khi nâng cấp, trước khi có ai đọc hay viết thêm: định đoạt kho cũ MỘT lần, bằng MỘT lần ghi. Từ đó kho nào cũng có dấu, không còn trạng thái "không rõ của ai" để chữ
 * mới rơi vào. Gọi bao nhiêu lần, từ cửa sổ nào hay service worker cũng được.
 * - Chưa tài khoản nào dùng máy này → của lúc chưa đăng nhập, giữ nguyên.
 * - Cờ đăng nhập còn bật (lần cuối app chạy, họ đang đăng nhập) → của người đó. Phải xét trước khi cờ tắt (auth.init thấy hết phiên là tắt).
 * - Đã đăng xuất → cái gì chắc của tài khoản thì vào ngăn của họ, còn lại cất riêng, kho mới bắt đầu trống.
 */
export async function settleOldStore(): Promise<void> {
  if ((await chrome.storage.local.get(BBQ_ACCOUNT_ROWS_KEY))[BBQ_ACCOUNT_ROWS_KEY] === undefined) await alone(divide)
}

async function divide(): Promise<void> {
  const all = await chrome.storage.local.get([BBQ_ACCOUNT_ROWS_KEY, BBQ_DATA_OWNER_USER_ID_KEY, BBQ_AUTH_LOGGED_IN_KEY, ...WAITING, ...CACHED_KEYS, FOLDERS_CACHE_KEY])
  if (all[BBQ_ACCOUNT_ROWS_KEY] !== undefined) return // cửa sổ khác vừa làm xong
  const rows = <T = Row>(key: string): T[] => (Array.isArray(all[key]) ? (all[key] as T[]) : [])
  // Bản ≤ 1.3.1 chưa ghi tên chủ, nhưng hàng tải từ máy chủ có mang.
  const last = (all[BBQ_DATA_OWNER_USER_ID_KEY] as string | undefined) || [...CACHED_KEYS, FOLDERS_CACHE_KEY].flatMap((key) => rows(key)).find((r) => r.user_id)?.user_id
  if (!last || all[BBQ_AUTH_LOGGED_IN_KEY] === true) return chrome.storage.local.set({ [BBQ_ACCOUNT_ROWS_KEY]: last || '' })

  const cached = Object.fromEntries(CACHED_KEYS.map((key) => [key, rows(key).filter(unsentRow)]))
  // Chắc của tài khoản: hàng từng lên máy chủ, ghi chú trong thư mục và phần nội dung của ghi chú không có trên máy này (chỉ nằm trên máy chủ).
  const sure = new Set<string>()
  const mark = (key: string, waiting: string, hangs: (r: Row) => boolean): Row[] => {
    const both = [...cached[key], ...rows(waiting)]
    for (const r of both) if (r.user_id || r.synced_at || hangs(r)) sure.add(r.id)
    return both
  }
  const foldersHere = new Set([...rows(FOLDERS_CACHE_KEY).filter((f) => !f.user_id), ...rows(KEYS.folders)].map((f) => f.id))
  const notesHere = new Set(mark(NOTES_CACHE_KEY, KEYS.notes, (n) => !!n.folder_id && !foldersHere.has(n.folder_id)).filter((n) => !sure.has(n.id)).map((n) => n.id))
  mark(NOTE_BODIES_CACHE_KEY, KEYS.noteBodies, (b) => !notesHere.has(b.note_id!))
  mark(CALENDAR_EVENTS_CACHE_KEY, KEYS.calendarEvents, () => false)

  const part = (known: boolean): ForeignStash => {
    const pick = <T extends { id: string }>(list: T[]): T[] => list.filter((r) => sure.has(r.id) === known)
    return {
      stashedAt: new Date().toISOString(),
      notes: pick(notSynced(rows<LocalNote>(KEYS.notes))),
      noteBodies: pick(notSynced(rows<LocalNoteBody>(KEYS.noteBodies))),
      folders: pick(notSynced(rows<LocalFolder>(KEYS.folders))),
      bookmarks: pick(notSynced(rows<LocalBookmark>(KEYS.bookmarks))),
      calendarEvents: pick(notSynced(rows<LocalCalendarEvent>(KEYS.calendarEvents))),
      cached: Object.fromEntries(CACHED_KEYS.map((key) => [key, pick(cached[key])])),
    }
  }
  const theirs = part(true), unclear = part(false)
  const stashMap = await readStashMap()
  if (hasRows(theirs)) stashMap[last] = joinStash(theirs, stashMap[last])
  await rememberFormerSalts([...rows<LocalFolder>(FOLDERS_CACHE_KEY), ...rows<LocalFolder>(KEYS.folders)])
  await renameConflictOwner('', OLD_ROWS_OWNER)
  await chrome.storage.local.set({
    [BBQ_FOREIGN_STASH_KEY]: stashMap,
    ...(hasRows(unclear) ? { [BBQ_OLD_ROWS_KEY]: { ...unclear, last } satisfies OldRows } : {}),
    ...Object.fromEntries([...WAITING, ...CACHED_KEYS, FOLDERS_CACHE_KEY].map((key) => [key, []])),
    [BBQ_ACCOUNT_ROWS_KEY]: '',
  })
}

async function read(): Promise<OldRows | null> {
  const raw: unknown = (await chrome.storage.local.get(BBQ_OLD_ROWS_KEY))[BBQ_OLD_ROWS_KEY]
  return typeof raw === 'object' && raw !== null && typeof (raw as OldRows).last === 'string' ? { ...emptyStash(), ...(raw as OldRows) } : null
}

export interface OldRowsNotice {
  /** Bấm × rồi: chỉ còn hiện trong Cài đặt. */
  hidden: boolean
  /** Chỉ có khi người xem đang đăng nhập đúng tài khoản dùng kho cũ gần nhất: số mục, ngày viết sớm nhất và muộn nhất. Không có tên hay nội dung. */
  offer?: { count: number; from: string; to: string }
}

/** Máy này còn phần cũ chưa rõ của ai không? `viewer`: id tài khoản đang đăng nhập, '' = chưa đăng nhập. */
export async function oldRowsNotice(viewer: string): Promise<OldRowsNotice | null> {
  const old = await read()
  if (!old) return null
  const hidden = old.hiddenFor?.includes(viewer) ?? false
  if (viewer !== old.last) return { hidden }
  const every = [old.notes, old.noteBodies, old.folders, old.bookmarks, old.calendarEvents, ...Object.values(old.cached ?? {})].flat() as { created_at?: string; updated_at?: string }[]
  const dates = every.flatMap((r) => [r.created_at, r.updated_at]).filter((d): d is string => !!d).sort()
  return { hidden, offer: { count: countRows(old) || old.folders.length, from: dates[0] ?? '', to: dates[dates.length - 1] ?? '' } }
}

export async function hideOldRowsNotice(viewer: string): Promise<void> {
  await withWebLock(LOCAL_STORE_LOCK, async () => {
    const old = await read()
    if (old) await chrome.storage.local.set({ [BBQ_OLD_ROWS_KEY]: { ...old, hiddenFor: [...new Set([...(old.hiddenFor ?? []), viewer])] } })
  })
}

/** Người dùng đã đăng nhập đúng tài khoản đó VÀ bấm đồng ý → phần cũ vào kho của họ, trong một lần ghi. Sai người, hoặc kho đang mở không phải của họ → không làm gì. */
export async function claimOldRows(userId: string): Promise<boolean> {
  return alone(async () => {
    const old = await read()
    if (!old || old.last !== userId || (await chrome.storage.local.get(BBQ_ACCOUNT_ROWS_KEY))[BBQ_ACCOUNT_ROWS_KEY] !== userId) return false
    await chrome.storage.local.set({ ...(await writesToReturn(old)), [BBQ_OLD_ROWS_KEY]: null })
    await renameConflictOwner(OLD_ROWS_OWNER, userId)
    return true
  })
}
