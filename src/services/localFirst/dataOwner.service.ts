import {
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
}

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
      (r: { id: string; updated_at: string; synced_at?: string | null }) =>
        (!r.synced_at || new Date(r.updated_at) > new Date(r.synced_at)) && !alreadyStashed.has(r.id),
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

/** Append entries chưa có id trùng vào local-first store. */
async function restoreArray<T extends { id: string }>(key: string, entries: T[]): Promise<void> {
  if (entries.length === 0) return
  const current = await localStore.getArray<T>(key)
  const existing = new Set(current.map((e) => e.id))
  const merged = [...current, ...entries.filter((e) => !existing.has(e.id))]
  await localStore.setArray(key, merged)
}

async function restoreOwnStash(userId: string): Promise<boolean> {
  const stashMap = await readStashMap()
  const stash = stashMap[userId]
  if (!stash) return false
  await restoreArray(LOCAL_STORAGE_KEYS.folders, stash.folders ?? [])
  await restoreArray(LOCAL_STORAGE_KEYS.notes, stash.notes ?? [])
  await restoreArray(LOCAL_STORAGE_KEYS.noteBodies, stash.noteBodies ?? [])
  await restoreArray(LOCAL_STORAGE_KEYS.bookmarks, stash.bookmarks ?? [])
  await restoreArray(LOCAL_STORAGE_KEYS.calendarEvents, stash.calendarEvents ?? [])
  delete stashMap[userId]
  await chrome.storage.local.set({ [BBQ_FOREIGN_STASH_KEY]: stashMap })
  return true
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
    await chrome.storage.local.set({ [BBQ_DATA_OWNER_USER_ID_KEY]: currentUserId })
    return { status: owner === null ? 'first-login' : 'same-owner', restoredOwnStash }
  }

  // owner !== currentUserId → quarantine phần chưa-sync của owner cũ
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
  const join = <T extends { id: string }>(now: T[], before: T[] | undefined): T[] => {
    const ids = new Set(now.map((r) => r.id))
    return [...now, ...(before ?? []).filter((r) => !ids.has(r.id))]
  }
  stashMap[owner] = {
    stashedAt: new Date().toISOString(),
    notes: join(unsent.notes, kept?.notes),
    noteBodies: join(unsent.noteBodies, kept?.noteBodies),
    calendarEvents: join(unsent.calendarEvents, kept?.calendarEvents),
    folders: join(notSynced(folders), kept?.folders),
    bookmarks: join(notSynced(bookmarks), kept?.bookmarks),
  }
  await chrome.storage.local.set({ [BBQ_FOREIGN_STASH_KEY]: stashMap })

  await keepUnsentEdits(owner, new Set([...stashMap[owner].notes, ...stashMap[owner].noteBodies, ...stashMap[owner].calendarEvents].map((r) => r.id)))
  // PURGE: local-first store + cache account-scoped + queue (bản xung đột ở lại, có ghi tên chủ)
  await localStore.clearAllLocal()
  await chrome.storage.local.remove(ACCOUNT_SCOPED_KEYS)

  await chrome.storage.local.set({ [BBQ_DATA_OWNER_USER_ID_KEY]: currentUserId })
  const restoredOwnStash = await restoreOwnStash(currentUserId)
  return { status: 'foreign-stashed', restoredOwnStash }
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
