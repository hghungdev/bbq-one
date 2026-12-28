import {
  BBQ_ACCOUNT_ROWS_KEY,
  BBQ_DATA_OWNER_USER_ID_KEY,
  BBQ_FOREIGN_STASH_KEY,
  BBQ_PENDING_DELETE_COMMITS_KEY,
  BOOKMARKS_CACHE_KEY,
  FOLDERS_CACHE_KEY,
  NOTE_BODIES_CACHE_KEY,
  NOTES_CACHE_KEY,
} from '@/constants/storage'
import { CALENDAR_EVENTS_CACHE_KEY } from '@/constants/calendar'
import { claimConflictBackups, stashConflictBackup, type ConflictBackupKind } from '@/utils/syncConflict'
import { readCachedRows, withCachedEdits } from './cachedEdits'
import { localStore } from './localStore.service'
import { OWN_WRITES_KEYS } from '@/services/ownWrites.service'
import { LOCAL_STORE_LOCK, withWebLock } from '@/utils/webLock'
import { LOCAL_STORAGE_KEYS } from '@/types/localFirst'
import type {
  LocalBookmark,
  LocalCalendarEvent,
  LocalFolder,
  LocalNote,
  LocalNoteBody,
} from '@/types/localFirst'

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

type CachedRow = { id: string; updated_at: string; synced_at?: string | null }
const CACHED_KEYS = [NOTES_CACHE_KEY, NOTE_BODIES_CACHE_KEY, CALENDAR_EVENTS_CACHE_KEY]
const unsentRow = (r: CachedRow): boolean => !r.synced_at || new Date(r.updated_at) > new Date(r.synced_at)

export interface OwnershipCheckResult {
  status: 'first-login' | 'same-owner' | 'foreign-stashed'
  /** true = stash của CHÍNH user này (từ lần bị đổi account trước) đã được trả về bbqone_local_*. */
  restoredOwnStash: boolean
}

/** Cache account-scoped bị purge khi đổi owner (KHÔNG gồm theme/lang/tab — đó là per-device). */
const ACCOUNT_SCOPED_KEYS = [
  NOTES_CACHE_KEY,
  NOTE_BODIES_CACHE_KEY,
  FOLDERS_CACHE_KEY,
  CALENDAR_EVENTS_CACHE_KEY,
  BOOKMARKS_CACHE_KEY,
  BBQ_PENDING_DELETE_COMMITS_KEY,
  ...OWN_WRITES_KEYS,
]

/**
 * QC1: bản sửa của chủ cũ chưa kịp lên máy chủ mà chỉ nằm trong cache (ghi chú đã có trên mây, sửa lúc mất mạng / máy chủ lỗi) → cất vào "Xung đột đồng
 * bộ" dưới tên chủ cũ. Người mới không thấy; chủ cũ đăng nhập lại thì lấy lại được. Trước đây bị xóa cùng cache.
 */
async function keepUnsentEdits(owner: string, alreadyStashed: ReadonlySet<string>): Promise<void> {
  await claimConflictBackups(owner)
  const kinds: [string, ConflictBackupKind][] = [
    [NOTES_CACHE_KEY, 'note'],
    [CALENDAR_EVENTS_CACHE_KEY, 'calendar'],
    [NOTE_BODIES_CACHE_KEY, 'note_body'],
  ]
  const cached = await chrome.storage.local.get(kinds.map(([key]) => key))
  // Lưu nội dung cũng đổi giờ của ghi chú chứa nó → chỉ cất dòng "tên ghi chú" khi không có nội dung nào của nó được cất.
  const rowsOf = (key: string): { id: string; note_id?: string; updated_at: string; synced_at?: string | null }[] =>
    (Array.isArray(cached[key]) ? cached[key] : []).filter(
      (r: CachedRow) => unsentRow(r) && !alreadyStashed.has(r.id),
    )
  const withBody = new Set(rowsOf(NOTE_BODIES_CACHE_KEY).map((b) => b.note_id))
  for (const [key, kind] of kinds) {
    for (const row of rowsOf(key)) {
      if (kind === 'note' && withBody.has(row.id)) continue
      await stashConflictBackup(kind, row, 'mine', owner)
    }
  }
}

async function readStashMap(): Promise<Record<string, ForeignStash>> {
  const chunk = await chrome.storage.local.get(BBQ_FOREIGN_STASH_KEY)
  const raw = chunk[BBQ_FOREIGN_STASH_KEY]
  return typeof raw === 'object' && raw !== null ? (raw as Record<string, ForeignStash>) : {}
}

/** `now` + những hàng của `before`. Trùng id (cửa sổ thứ hai thoát sau, còn giữ bản cũ) → bản sửa sau thắng. */
function join<T extends { id: string; updated_at?: string }>(now: readonly T[], before: readonly T[] | undefined): T[] {
  const kept = new Map((before ?? []).map((r) => [r.id, r]))
  const out = now.map((r) => {
    const other = kept.get(r.id)
    kept.delete(r.id)
    return other && new Date(other.updated_at ?? 0) > new Date(r.updated_at ?? 0) ? other : r
  })
  return [...out, ...kept.values()]
}

/** Trả phần đã cất về đúng chỗ, trong một lần ghi: popup đóng giữa chừng thì hoặc chưa trả gì, hoặc đã trả đủ. Gọi khi đang giữ khóa ghi hai cache. */
async function restoreOwnStash(userId: string): Promise<boolean> {
  return withWebLock(LOCAL_STORE_LOCK, async () => {
    const stashMap = await readStashMap()
    const stash = stashMap[userId]
    if (!stash) return false
    const next: Record<string, unknown> = {}
    for (const [key, rows] of [
      [LOCAL_STORAGE_KEYS.folders, stash.folders],
      [LOCAL_STORAGE_KEYS.notes, stash.notes],
      [LOCAL_STORAGE_KEYS.noteBodies, stash.noteBodies],
      [LOCAL_STORAGE_KEYS.bookmarks, stash.bookmarks],
      [LOCAL_STORAGE_KEYS.calendarEvents, stash.calendarEvents],
    ] as [string, { id: string }[] | undefined][]) {
      if (rows?.length) next[key] = join(await localStore.getArray<{ id: string }>(key), rows)
    }
    // Hàng trong cache mà đã gửi rồi (bản tải về) thì nhường bản chưa gửi của máy này.
    for (const [key, rows] of Object.entries(stash.cached ?? {})) {
      const here = await localStore.getArray<CachedRow>(key)
      const newer = new Set(here.filter(unsentRow).map((r) => r.id))
      const back = rows.filter((r) => !newer.has(r.id))
      const ids = new Set(back.map((r) => r.id))
      next[key] = [...here.filter((r) => !ids.has(r.id)), ...back]
    }
    delete stashMap[userId]
    await chrome.storage.local.set({ ...next, [BBQ_FOREIGN_STASH_KEY]: stashMap })
    return true
  })
}

/**
 * A2: không còn ai đăng nhập → mọi thứ chưa gửi của người vừa thoát rời kho đang mở, vào ngăn mang tên họ; cache trống. Màn hình, thanh địa chỉ, file sao lưu, lượt khôi phục
 * từ file đều chỉ thấy kho đang mở. Đăng nhập lại thì restoreOwnStash trả về, đồng bộ gửi tiếp. MỘT lần ghi.
 * `wasSignedIn`: chính cửa sổ này vừa hết phiên. Không phải thì dựa vào dấu (phiên mất lúc app đóng); không có dấu = kho của lúc chưa đăng nhập, để yên —
 * trừ hàng từng lên máy chủ, còn sót từ bản ≤ 2.5.1, chắc chắn là của tài khoản.
 * Gọi khi đang giữ khóa ghi hai cache.
 */
export async function putAwayAccountRows(wasSignedIn: boolean): Promise<void> {
  await withWebLock(LOCAL_STORE_LOCK, async () => {
    const keys = LOCAL_STORAGE_KEYS
    const waiting = [keys.notes, keys.noteBodies, keys.folders, keys.bookmarks, keys.calendarEvents]
    const all = await chrome.storage.local.get([BBQ_DATA_OWNER_USER_ID_KEY, BBQ_ACCOUNT_ROWS_KEY, ...waiting, ...CACHED_KEYS])
    const owner: unknown = all[BBQ_ACCOUNT_ROWS_KEY] ?? all[BBQ_DATA_OWNER_USER_ID_KEY]
    if (typeof owner !== 'string') return
    const whole = wasSignedIn || all[BBQ_ACCOUNT_ROWS_KEY] !== undefined
    const rows = <T>(key: string): T[] => (Array.isArray(all[key]) ? (all[key] as T[]) : [])
    const cached = Object.fromEntries(CACHED_KEYS.map((key) => [key, rows<CachedRow>(key).filter((r) => unsentRow(r) && (whole || !!r.synced_at))]))
    if (!whole && !CACHED_KEYS.some((key) => rows<CachedRow>(key).some((r) => r.synced_at))) return
    const stashMap = await readStashMap()
    const kept = stashMap[owner]
    const mine = <T extends { id: string; __synced?: boolean }>(key: string, before: T[] | undefined): T[] => join(whole ? notSynced(rows<T>(key)) : [], before)
    const stash: ForeignStash = {
      stashedAt: new Date().toISOString(),
      notes: mine(keys.notes, kept?.notes),
      noteBodies: mine(keys.noteBodies, kept?.noteBodies),
      folders: mine(keys.folders, kept?.folders),
      bookmarks: mine(keys.bookmarks, kept?.bookmarks),
      calendarEvents: mine(keys.calendarEvents, kept?.calendarEvents),
      cached: Object.fromEntries(CACHED_KEYS.map((key) => [key, join(cached[key], kept?.cached?.[key])])),
    }
    const count = Object.values({ ...stash, ...stash.cached }).reduce<number>((n, v) => n + (Array.isArray(v) ? v.length : 0), 0)
    if (count > 0) stashMap[owner] = stash
    await chrome.storage.local.set({
      [BBQ_FOREIGN_STASH_KEY]: stashMap,
      ...(whole ? Object.fromEntries(waiting.map((key) => [key, []])) : {}),
      ...Object.fromEntries(CACHED_KEYS.map((key) => [key, whole ? [] : rows<CachedRow>(key).filter((r) => !r.synced_at)])),
      ...(whole ? { [FOLDERS_CACHE_KEY]: [] } : {}),
    })
    await chrome.storage.local.remove(BBQ_ACCOUNT_ROWS_KEY)
  })
}

/** Số mục của người vừa đăng xuất còn chờ gửi trên máy này (nội dung thuộc ghi chú nào thì tính chung với ghi chú đó). */
export async function putAwayCount(): Promise<number> {
  const owner: unknown = (await chrome.storage.local.get(BBQ_DATA_OWNER_USER_ID_KEY))[BBQ_DATA_OWNER_USER_ID_KEY]
  const stash = typeof owner === 'string' ? (await readStashMap())[owner] : undefined
  if (!stash) return 0
  const ids = new Set<string>([...stash.notes, ...stash.bookmarks, ...stash.calendarEvents].map((r) => r.id))
  for (const b of stash.noteBodies) ids.add(b.note_id)
  for (const r of Object.values(stash.cached ?? {}).flat()) ids.add((r as { note_id?: string }).note_id ?? r.id)
  return ids.size
}

const notSynced = <T extends { __synced?: boolean }>(arr: T[]): T[] =>
  arr.filter((e) => !e.__synced)

/**
 * Gọi khi SIGNED_IN, TRƯỚC mọi push. Đảm bảo local data thuộc đúng user hiện tại:
 * - owner null (anonymous/fresh) → nhận owner, push như cũ (onboarding local-first giữ nguyên).
 * - owner === user → như cũ (kèm restore stash nếu có).
 * - owner !== user → stash phần chưa-sync của owner cũ, PURGE cache/local/queue/backups,
 *   nhận owner mới, restore stash của user mới nếu có.
 */
export async function ensureLocalDataOwnership(
  currentUserId: string,
): Promise<OwnershipCheckResult> {
  const chunk = await chrome.storage.local.get(BBQ_DATA_OWNER_USER_ID_KEY)
  const owner = (chunk[BBQ_DATA_OWNER_USER_ID_KEY] as string | undefined) ?? null

  if (owner === null || owner === currentUserId) {
    const restoredOwnStash = await restoreOwnStash(currentUserId)
    await chrome.storage.local.set({ [BBQ_DATA_OWNER_USER_ID_KEY]: currentUserId, [BBQ_ACCOUNT_ROWS_KEY]: currentUserId })
    return { status: owner === null ? 'first-login' : 'same-owner', restoredOwnStash }
  }

  // owner !== currentUserId → quarantine phần chưa-sync của owner cũ. Giữ khóa kho chờ gửi suốt lúc đọc → cất → dọn: lượt ghi còn dở của người cũ không rơi vào kho của người mới.
  await withWebLock(LOCAL_STORE_LOCK, () => stashAndPurge(owner))

  await chrome.storage.local.set({ [BBQ_DATA_OWNER_USER_ID_KEY]: currentUserId, [BBQ_ACCOUNT_ROWS_KEY]: currentUserId })
  const restoredOwnStash = await restoreOwnStash(currentUserId)
  return { status: 'foreign-stashed', restoredOwnStash }
}

async function stashAndPurge(owner: string): Promise<void> {
  const [notes, noteBodies, folders, bookmarks, calendarEvents] = await Promise.all([
    localStore.getArray<LocalNote>(LOCAL_STORAGE_KEYS.notes),
    localStore.getArray<LocalNoteBody>(LOCAL_STORAGE_KEYS.noteBodies),
    localStore.getArray<LocalFolder>(LOCAL_STORAGE_KEYS.folders),
    localStore.getArray<LocalBookmark>(LOCAL_STORAGE_KEYS.bookmarks),
    localStore.getArray<LocalCalendarEvent>(LOCAL_STORAGE_KEYS.calendarEvents),
  ])
  // R4: chữ gõ sau khi tạo lúc mất mạng chỉ nằm trong cache.
  const cached = await readCachedRows()
  const latest = <T extends { id: string; updated_at: string; __synced?: boolean }>(rows: T[]): T[] => notSynced(rows).map((r) => withCachedEdits(r, cached.get(r.id)))
  const unsent = { notes: latest(notes), noteBodies: latest(noteBodies), calendarEvents: latest(calendarEvents) }
  const stashMap = await readStashMap()
  // V3: lần trước popup có thể bị đóng giữa lúc dọn (kho đã trống, chưa kịp đổi tên chủ) → gộp vào phần đã cất, không thay bằng danh sách rỗng.
  const kept = stashMap[owner]
  stashMap[owner] = {
    stashedAt: new Date().toISOString(),
    notes: join(unsent.notes, kept?.notes),
    noteBodies: join(unsent.noteBodies, kept?.noteBodies),
    calendarEvents: join(unsent.calendarEvents, kept?.calendarEvents),
    folders: join(notSynced(folders), kept?.folders),
    bookmarks: join(notSynced(bookmarks), kept?.bookmarks),
    ...(kept?.cached ? { cached: kept.cached } : {}),
  }
  await chrome.storage.local.set({ [BBQ_FOREIGN_STASH_KEY]: stashMap })

  await keepUnsentEdits(owner, new Set([...stashMap[owner].notes, ...stashMap[owner].noteBodies, ...stashMap[owner].calendarEvents].map((r) => r.id)))
  // PURGE: local-first store + cache account-scoped + queue (bản xung đột ở lại, có ghi tên chủ)
  await localStore.clearAllLocal()
  await chrome.storage.local.remove(ACCOUNT_SCOPED_KEYS)
}

/**
 * N3.1: guard tại-thời-điểm-push cho MỌI đường push (autoSync alarm, network-restore,
 * manual sync, post-login). true = được phép push local data dưới user này:
 * owner null (anonymous onboarding) hoặc owner === currentUserId.
 */
export async function isPushAllowedFor(currentUserId: string | null): Promise<boolean> {
  if (!currentUserId) return false
  const chunk = await chrome.storage.local.get(BBQ_DATA_OWNER_USER_ID_KEY)
  const owner = (chunk[BBQ_DATA_OWNER_USER_ID_KEY] as string | undefined) ?? null
  return owner === null || owner === currentUserId
}
