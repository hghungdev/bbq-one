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
import { guestBackupsTo, stashConflictBackup, type ConflictBackupKind } from '@/utils/syncConflict'
import { toStorable } from '@/utils/cacheWrite'
import { rememberFormerSalts } from '@/services/formerSalts.service'
import { readCachedRows, withCachedEdits } from './cachedEdits'
import { emptyStash, readStashMap, STORE_OWNER_KEYS, storeOwner, type CachedRow, type ForeignStash } from './foreignStash'
import { localStore } from './localStore.service'
import { secureFoldersInUse, UNSENT_KEYS } from './secureFoldersInUse'
import { OWN_WRITES_KEYS } from '@/services/ownWrites.service'
import { CONFLICT_BACKUPS_LOCK, LOCAL_STORE_LOCK, withWebLock } from '@/utils/webLock'
import { LOCAL_STORAGE_KEYS } from '@/types/localFirst'
import type {
  LocalBookmark,
  LocalCalendarEvent,
  LocalFolder,
  LocalNote,
  LocalNoteBody,
} from '@/types/localFirst'

export const CACHED_KEYS = [NOTES_CACHE_KEY, NOTE_BODIES_CACHE_KEY, CALENDAR_EVENTS_CACHE_KEY]
export const unsentRow = (r: CachedRow): boolean => !r.synced_at || new Date(r.updated_at) > new Date(r.synced_at)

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

/** Hai ngăn thành một; `now` là phần vừa cất. */
export const joinStash = (now: ForeignStash, before: ForeignStash | undefined): ForeignStash => ({
  stashedAt: now.stashedAt,
  notes: join(now.notes, before?.notes),
  noteBodies: join(now.noteBodies, before?.noteBodies),
  folders: join(now.folders, before?.folders),
  bookmarks: join(now.bookmarks, before?.bookmarks),
  calendarEvents: join(now.calendarEvents, before?.calendarEvents),
  cached: Object.fromEntries(CACHED_KEYS.map((key) => [key, join(now.cached?.[key] ?? [], before?.cached?.[key])])),
})

/** Những gì phải ghi để trả một ngăn về kho đang mở. Gọi khi đang giữ khóa ghi hai cache và LOCAL_STORE_LOCK. */
async function writesToReturn(stash: ForeignStash): Promise<Record<string, unknown>> {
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
  return next
}

/**
 * Kho đang mở từ giờ là của `userId`, phần đã cất của họ (nếu có) về đúng chỗ — MỘT lần ghi: popup đóng giữa chừng thì hoặc chưa đổi gì, hoặc đã xong hết. Trả true = có phần được trả.
 * `fromGuest`: kho vừa rồi là của lúc chưa đăng nhập → bản xung đột của lúc đó đi cùng hàng của nó, không nằm lại cho người đăng xuất sau đó thấy.
 * Gọi khi đang giữ khóa ghi hai cache.
 */
async function openStoreFor(userId: string, fromGuest: boolean): Promise<boolean> {
  return withWebLock(LOCAL_STORE_LOCK, () => withWebLock(CONFLICT_BACKUPS_LOCK, async () => {
    const { [userId]: stash, ...others } = await readStashMap()
    await chrome.storage.local.set({
      ...(stash ? { ...(await writesToReturn(stash)), [BBQ_FOREIGN_STASH_KEY]: others } : {}),
      ...(fromGuest ? { ...(await guestBackupsTo(userId)), [BOOKMARKS_CACHE_KEY]: [] } : {}),
      [BBQ_DATA_OWNER_USER_ID_KEY]: userId,
      [BBQ_ACCOUNT_ROWS_KEY]: userId,
    })
    return !!stash
  }))
}

/**
 * A2: không còn ai đăng nhập → mọi thứ chưa gửi của người vừa thoát rời kho đang mở, vào ngăn mang tên họ; cache trống. Màn hình, thanh địa chỉ, file sao lưu, lượt khôi phục
 * từ file đều chỉ thấy kho đang mở. Đăng nhập lại thì openStoreFor trả về, đồng bộ gửi tiếp. Danh sách bản sao lưu dấu trang chỉ là bản tải về → bỏ. MỘT lần ghi.
 * `left`: người mà chính cửa sổ này vừa hết phiên; null = không có (mở app lên đã không có phiên) → dựa vào dấu.
 * D3: cửa sổ khác đã cất rồi (dấu không còn là `left`) thì thôi — từ lúc đó kho là của người đến sau.
 * Kho của bản ≤ 2.5.1 phải qua settleOldStore() trước. Gọi khi đang giữ khóa ghi hai cache.
 */
export async function putAwayAccountRows(left: string | null): Promise<void> {
  await withWebLock(LOCAL_STORE_LOCK, async () => {
    const keys = LOCAL_STORAGE_KEYS
    const waiting = [keys.notes, keys.noteBodies, keys.folders, keys.bookmarks, keys.calendarEvents]
    const all = await chrome.storage.local.get([...STORE_OWNER_KEYS, ...waiting, ...CACHED_KEYS, FOLDERS_CACHE_KEY, ...UNSENT_KEYS])
    const owner = storeOwner(all)
    if (typeof owner !== 'string' || owner === '' || (left !== null && owner !== left)) return
    const rows = <T>(key: string): T[] => (Array.isArray(all[key]) ? (all[key] as T[]) : [])
    const stash: ForeignStash = {
      stashedAt: new Date().toISOString(),
      notes: notSynced(rows<LocalNote>(keys.notes)),
      noteBodies: notSynced(rows<LocalNoteBody>(keys.noteBodies)),
      folders: join(notSynced(rows<LocalFolder>(keys.folders)), secureFoldersInUse(rows<LocalFolder>(FOLDERS_CACHE_KEY), all, owner)),
      bookmarks: notSynced(rows<LocalBookmark>(keys.bookmarks)),
      calendarEvents: notSynced(rows<LocalCalendarEvent>(keys.calendarEvents)),
      cached: Object.fromEntries(CACHED_KEYS.map((key) => [key, rows<CachedRow>(key).filter(unsentRow)])),
    }
    // D2: danh sách thư mục sắp bị bỏ, mà chữ trong ngăn còn mang khóa của nó.
    await rememberFormerSalts([...rows<LocalFolder>(FOLDERS_CACHE_KEY), ...rows<LocalFolder>(keys.folders)])
    const stashMap = await readStashMap()
    const joined = joinStash(stash, stashMap[owner])
    if (hasRows(joined)) stashMap[owner] = joined
    await chrome.storage.local.set({
      [BBQ_FOREIGN_STASH_KEY]: stashMap,
      ...Object.fromEntries([...waiting, ...CACHED_KEYS, FOLDERS_CACHE_KEY, BOOKMARKS_CACHE_KEY].map((key) => [key, []])),
      [BBQ_ACCOUNT_ROWS_KEY]: '',
    })
  })
}

/** D3: hàng chưa gửi mà một cửa sổ thoát muộn còn giữ → thẳng vào ngăn của `account`. `rows` theo khóa cache, đã niêm phong như khi ghi kho. */
export async function putAwayLate(account: string, rows: Record<string, readonly CachedRow[]>): Promise<void> {
  const late = Object.entries(rows).map(([key, list]) => [key, toStorable(list.filter(unsentRow)) as CachedRow[]] as const).filter(([, list]) => list.length > 0)
  if (late.length === 0) return
  await withWebLock(LOCAL_STORE_LOCK, async () => {
    const stashMap = await readStashMap()
    const kept = stashMap[account] ?? emptyStash()
    stashMap[account] = { ...kept, cached: { ...kept.cached, ...Object.fromEntries(late.map(([key, list]) => [key, join(list, kept.cached?.[key])])) } }
    await chrome.storage.local.set({ [BBQ_FOREIGN_STASH_KEY]: stashMap })
  })
}

/** Số mục của người vừa đăng xuất còn chờ gửi trên máy này. */
export async function putAwayCount(): Promise<number> {
  const owner: unknown = (await chrome.storage.local.get(BBQ_DATA_OWNER_USER_ID_KEY))[BBQ_DATA_OWNER_USER_ID_KEY]
  const stash = typeof owner === 'string' ? (await readStashMap())[owner] : undefined
  return stash ? countRows(stash) : 0
}
export const hasRows = (s: ForeignStash): boolean => [s.notes, s.noteBodies, s.folders, s.bookmarks, s.calendarEvents, ...Object.values(s.cached ?? {})].some((list) => list.length > 0)
/** Số mục người dùng thấy: nội dung thuộc ghi chú nào thì tính chung với ghi chú đó, thư mục không tính. */
export function countRows(stash: ForeignStash): number {
  const ids = new Set<string>([...stash.notes, ...stash.bookmarks, ...stash.calendarEvents].map((r) => r.id))
  for (const b of stash.noteBodies) ids.add(b.note_id)
  for (const r of Object.values(stash.cached ?? {}).flat()) ids.add((r as { note_id?: string }).note_id ?? r.id)
  return ids.size
}

export const notSynced = <T extends { __synced?: boolean }>(arr: T[]): T[] =>
  arr.filter((e) => !e.__synced)

/**
 * Gọi khi SIGNED_IN, TRƯỚC mọi push. Đảm bảo local data thuộc đúng user hiện tại:
 * - owner null (anonymous/fresh) → nhận owner, push như cũ (onboarding local-first giữ nguyên). D1: người trước đã thoát và phần của họ đã cất (dấu '') cũng vậy:
 *   thứ viết từ đó tới giờ là của lúc chưa đăng nhập, đi theo người đăng nhập kế tiếp, không phải của người trước.
 * - owner === user → như cũ (kèm restore stash nếu có).
 * - owner !== user → stash phần chưa-sync của owner cũ, PURGE cache/local/queue/backups,
 *   nhận owner mới, restore stash của user mới nếu có.
 */
export async function ensureLocalDataOwnership(
  currentUserId: string,
): Promise<OwnershipCheckResult> {
  const chunk = await chrome.storage.local.get(STORE_OWNER_KEYS)
  const owner = (chunk[BBQ_DATA_OWNER_USER_ID_KEY] as string | undefined) ?? null

  if (owner === null || owner === currentUserId || chunk[BBQ_ACCOUNT_ROWS_KEY] === '') {
    // Hai sổ này ghi theo người trước.
    if (owner !== null && owner !== currentUserId) await chrome.storage.local.remove([BBQ_PENDING_DELETE_COMMITS_KEY, ...OWN_WRITES_KEYS])
    const restoredOwnStash = await openStoreFor(currentUserId, chunk[BBQ_ACCOUNT_ROWS_KEY] === '')
    return { status: owner === currentUserId ? 'same-owner' : 'first-login', restoredOwnStash }
  }

  // owner !== currentUserId → quarantine phần chưa-sync của owner cũ. Giữ khóa kho chờ gửi suốt lúc đọc → cất → dọn: lượt ghi còn dở của người cũ không rơi vào kho của người mới.
  await withWebLock(LOCAL_STORE_LOCK, () => stashAndPurge(owner))

  return { status: 'foreign-stashed', restoredOwnStash: await openStoreFor(currentUserId, false) }
}

async function stashAndPurge(owner: string): Promise<void> {
  const [notes, noteBodies, folders, bookmarks, calendarEvents] = await Promise.all([
    localStore.getArray<LocalNote>(LOCAL_STORAGE_KEYS.notes),
    localStore.getArray<LocalNoteBody>(LOCAL_STORAGE_KEYS.noteBodies),
    localStore.getArray<LocalFolder>(LOCAL_STORAGE_KEYS.folders),
    localStore.getArray<LocalBookmark>(LOCAL_STORAGE_KEYS.bookmarks),
    localStore.getArray<LocalCalendarEvent>(LOCAL_STORAGE_KEYS.calendarEvents),
  ])
  await rememberFormerSalts([...(await localStore.getArray<LocalFolder>(FOLDERS_CACHE_KEY)), ...folders]) // D2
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
    folders: join(join(notSynced(folders), secureFoldersInUse(await localStore.getArray<LocalFolder>(FOLDERS_CACHE_KEY), await chrome.storage.local.get(UNSENT_KEYS), owner)), kept?.folders),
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
 * owner null (anonymous onboarding) hoặc owner === currentUserId. Dấu '' (kho của lúc chưa đăng nhập, chưa ai nhận) → chưa: chờ ensureLocalDataOwnership.
 */
export async function isPushAllowedFor(currentUserId: string | null): Promise<boolean> {
  if (!currentUserId) return false
  const owner = storeOwner(await chrome.storage.local.get(STORE_OWNER_KEYS))
  return owner === undefined || owner === null || owner === currentUserId
}
