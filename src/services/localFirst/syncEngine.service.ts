import { supabase } from '@/services/supabase'
import { getCurrentUserId, isStillUser } from './authMode'
import { isPushAllowedFor } from './dataOwner.service'
import { secureFoldersOnServer, settleKeyChanges } from './folderKeyChanges'
import { pushShouldYield } from './pushGate'
import { FOLDERS_CACHE_KEY } from '@/constants/storage'
import { readCachedRows, withCachedEdits } from './cachedEdits'
import { isDeletedHere, localStore } from './localStore.service'
import { rememberRow, type GuardedTable } from '@/services/guardedUpdate'
import { LOCAL_STORAGE_KEYS } from '@/types/localFirst'
import type {
  LocalNote,
  LocalNoteBody,
  LocalFolder,
  LocalBookmark,
  LocalCalendarEvent,
  SyncResult,
} from '@/types/localFirst'
import { detectSyncConflicts } from './conflictDetector'
import type { ConflictReport } from './conflictDetector'
import { encryptFieldV2, isEncryptedEnvelope } from '@/utils/secureCrypto'
import { resolveAccountForPush, type AccountPushContext } from '@/utils/accountSession'

/** T4: đọc lại kho chờ gửi tối đa mỗi chừng này — đủ thưa để cả nghìn hàng không chậm đi. */
const PRESENCE_MS = 300

export type SyncStrategy = 'use-local' | 'use-cloud' | 'cancel'

/**
 * S2C1.4: account bật mã hóa → field plaintext phải thành v2 trước khi upsert.
 * Trả null = account bật nhưng khóa / chưa biết trạng thái → GIỮ LẠI ở local, lần sau đẩy.
 * Field đã là envelope (v1 secure folder / v2) → nguyên vẹn. V2: thư mục bảo mật mà còn field đọc được → lấy bản mã trong cache; không có thì cũng giữ lại.
 */
async function sealLocalRowForAccount<T extends Record<string, unknown>>(
  row: T,
  fields: string[],
  account: AccountPushContext | null,
  inSecureFolder: boolean,
  cached?: Record<string, unknown>,
): Promise<T | null> {
  if (!account && !inSecureFolder) return row
  const plain = fields.filter((f) => typeof row[f] === 'string' && !isEncryptedEnvelope(row[f] as string))
  if (plain.length === 0) return row
  if (inSecureFolder) {
    const sealed = fields.map((f) => cached?.[f])
    return sealed.every((v) => typeof v === 'string' && isEncryptedEnvelope(v)) ? { ...row, ...Object.fromEntries(fields.map((f, i) => [f, sealed[i]])) } : null
  }
  if (!account) return row
  if (!account.key) return null
  const out: Record<string, unknown> = { ...row }
  for (const f of plain) out[f] = await encryptFieldV2(row[f] as string, account.key, account.kid)
  return out as T
}

export { type ConflictReport }

/**
 * Pre-flight check trước khi sync.
 * Returns conflict report để UI có thể show dialog.
 */
export async function prepareSyncWithConflictCheck(): Promise<ConflictReport> {
  return detectSyncConflicts()
}

/**
 * Push toàn bộ local data lên cloud sau khi user đăng nhập.
 * - Idempotent: an toàn để gọi nhiều lần (dùng upsert)
 * - Khi thành công hoàn toàn: xóa local storage
 * - Khi partial failure: giữ lại các entry lỗi, clear những entry thành công
 *
 * @param strategy 'use-local' (default) = local overwrites cloud | 'use-cloud' = clear local | 'cancel' = no-op
 * @param chosen người dùng vừa tự chọn "giữ bản trên máy này" trong hộp hỏi lúc đăng nhập → ghi đè thẳng
 */
export async function pushLocalToCloud(
  strategy: SyncStrategy = 'use-local',
  chosen = false,
): Promise<SyncResult> {
  const emptyResult = {
    pushedNotes: 0,
    pushedNoteBodies: 0,
    pushedFolders: 0,
    pushedBookmarks: 0,
    pushedCalendarEvents: 0,
    errors: [],
    durationMs: 0,
  }

  if (strategy === 'cancel') {
    return { ...emptyResult, cancelled: true }
  }

  // N3.1: chốt chặn tại-thời-điểm-push — mọi caller (alarm, manual, post-login) đều qua đây.
  let userId: string
  try {
    userId = await getCurrentUserId()
  } catch {
    return { ...emptyResult, skippedForeignOwner: true }
  }
  if (!(await isPushAllowedFor(userId))) {
    console.warn('[BBQOne] pushLocalToCloud skipped — local data owned by another account')
    return { ...emptyResult, skippedForeignOwner: true }
  }

  if (strategy === 'use-cloud') {
    // Phase 1: clear local, giữ nguyên cloud
    await localStore.clearAllLocal()
    return { ...emptyResult, keptCloud: true }
  }

  // strategy === 'use-local' → existing logic (last-write-wins via upsert)
  const startedAt = Date.now()
  // S2C1.4: lỗi đọc trạng thái → fail-closed (giữ ghi chú plaintext ở local).
  const account = await resolveAccountForPush(userId).catch(
    (): AccountPushContext => ({ key: null, kid: 'k1' }),
  )
  const result: SyncResult = {
    pushedNotes: 0,
    pushedNoteBodies: 0,
    pushedFolders: 0,
    pushedBookmarks: 0,
    pushedCalendarEvents: 0,
    errors: [],
    durationMs: 0,
  }

  /**
   * W1–W3: hỏi máy chủ thư mục nào đang bảo mật rồi mới gửi ghi chú — danh sách trên máy có thể cũ. Lần đổi khóa nào còn dở thì áp nốt (đổi cả kho chờ gửi) TRƯỚC khi đọc
   * kho ở dưới. Hỏi không được thì cả lượt dừng ở đây, để lượt sau.
   */
  const notSent = (r: { __synced?: boolean }): boolean => !r.__synced
  const anyNote = (await localStore.getArray<LocalNote>(LOCAL_STORAGE_KEYS.notes)).some(notSent) || (await localStore.getArray<LocalNoteBody>(LOCAL_STORAGE_KEYS.noteBodies)).some(notSent)
  const secureThere = anyNote ? await secureFoldersOnServer() : []
  const undecided: ReadonlySet<string | null> = anyNote ? await settleKeyChanges(userId, secureThere) : new Set()

  /**
   * R6: hàng còn nằm trong kho chờ gửi có thể đã lên máy chủ rồi (lượt trước mất trả lời) và được viết tiếp. Cache biết điều đó:
   * - cache đã có mốc của máy chủ → xong từ trước, chỉ còn dọn (`null`);
   * - cache có, chưa có mốc → gửi bản mới nhất, nhưng chỉ THÊM; máy chủ đã có hàng này thì để syncFromCache so sổ rồi mới ghi;
   * - cache không có (khôi phục khi đổi tài khoản), hoặc người dùng vừa chọn → ghi đè như trước.
   */
  const cached = await readCachedRows()
  const send = async (table: GuardedTable, row: { id: string; updated_at: string }): Promise<void> => {
    await rememberRow(table, row)
    const { error } = await supabase
      .from(table)
      .upsert({ ...row, user_id: userId }, { onConflict: 'id', ignoreDuplicates: !chosen && cached.has(row.id) })
    if (error) throw error
    // T4: bị xóa đúng lúc đang gửi — máy chủ có thể nhận lệnh xóa trước → xóa lại.
    if (isDeletedHere(row.id)) await supabase.from(table).delete().eq('id', row.id)
  }
  /**
   * T4: danh sách đọc từ đầu lượt, mà lượt gửi đầu tiên có thể kéo dài. Hàng đã bị xóa (ở đây hoặc ở cửa sổ khác) trong lúc đó thì không gửi nữa.
   * T1: phiên đổi sang người khác giữa chừng → cũng dừng. V2: đang đổi khóa thư mục → nhường, hàng còn lại nằm yên trong kho chờ.
   */
  const goneFrom = (key: string, yields = true): ((row: { id: string; note_id?: string }) => Promise<boolean>) => {
    let ids = new Set<string>()
    let readAt = 0
    return async (row) => {
      if ((yields && (await pushShouldYield())) || isDeletedHere(row.id) || (row.note_id !== undefined && isDeletedHere(row.note_id)) || !(await isStillUser(userId))) return true
      if (Date.now() - readAt > PRESENCE_MS) {
        ids = new Set((await localStore.getArray<{ id: string }>(key)).map((r) => r.id))
        readAt = Date.now()
      }
      return !ids.has(row.id)
    }
  }
  const alreadyThere = (id: string): boolean => !chosen && !!cached.get(id)?.synced_at

  // Track IDs thành công để mark synced hoặc clear sau
  const syncedFolderIds = new Set<string>()
  const syncedNoteIds = new Set<string>()
  const syncedBodyIds = new Set<string>()
  const syncedBookmarkIds = new Set<string>()
  const syncedCalendarIds = new Set<string>()

  // 1. Folders trước (notes reference folders)
  const folders = await localStore.getArray<LocalFolder>(LOCAL_STORAGE_KEYS.folders)
  const folderGone = goneFrom(LOCAL_STORAGE_KEYS.folders, false) // thư mục phải lên trước thì mới bảo mật được
  for (const folder of folders) {
    if (folder.__synced) {
      syncedFolderIds.add(folder.id)
      continue
    }
    if (await folderGone(folder)) continue
    try {
      const { __synced: _s, ...rest } = folder
      // V2: chỉ THÊM. Lượt trước đã đưa thư mục lên rồi thì bản ở đây là bản cũ — ghi đè sẽ trả lại tên cũ, hoặc xóa mất khóa của thư mục vừa được bảo mật.
      const { error } = await supabase
        .from('folders')
        .upsert({ ...rest, user_id: userId }, { onConflict: 'id', ignoreDuplicates: true })
      if (error) throw error
      if (rest.is_secure) {
        const { secure_salt, pbkdf2_iterations, secure_verifier_enc } = rest
        const { error: keyError } = await supabase.from('folders').update({ is_secure: true, secure_salt, pbkdf2_iterations, secure_verifier_enc }).eq('id', rest.id).eq('is_secure', false)
        if (keyError) throw keyError
      }
      result.pushedFolders++
      syncedFolderIds.add(folder.id)
    } catch (e) {
      result.errors.push({
        entity: 'folder',
        id: folder.id,
        error: (e as Error).message,
      })
    }
  }

  // 2. Notes
  const shownFolders: unknown = (await chrome.storage.local.get(FOLDERS_CACHE_KEY))[FOLDERS_CACHE_KEY]
  const secureFolderIds = new Set([...folders, ...(Array.isArray(shownFolders) ? (shownFolders as LocalFolder[]) : [])].filter((f) => f.is_secure).map((f) => f.id))
  for (const f of secureThere) secureFolderIds.add(f.id)
  const notes = await localStore.getArray<LocalNote>(LOCAL_STORAGE_KEYS.notes)
  const folderOfLocalNote = new Map(notes.map((n) => [n.id, n.folder_id]))
  /** Note bị giữ lại (account khóa) — body của nó cũng phải chờ (FK note_id). */
  const heldNoteIds = new Set<string>()
  const noteGone = goneFrom(LOCAL_STORAGE_KEYS.notes)
  for (const note of notes) {
    if (note.__synced || alreadyThere(note.id)) {
      syncedNoteIds.add(note.id)
      continue
    }
    if (await noteGone(note)) continue
    try {
      const { __synced: _s, ...rest } = withCachedEdits(note, cached.get(note.id))
      const sealed = undecided.has(rest.folder_id)
        ? null
        : await sealLocalRowForAccount(rest, ['title'], account, secureFolderIds.has(rest.folder_id ?? ''), cached.get(note.id))
      if (!sealed) {
        heldNoteIds.add(note.id)
        result.heldForEncryption = (result.heldForEncryption ?? 0) + 1
        continue
      }
      await send('notes', sealed)
      result.pushedNotes++
      syncedNoteIds.add(note.id)
    } catch (e) {
      result.errors.push({
        entity: 'note',
        id: note.id,
        error: (e as Error).message,
      })
    }
  }

  // 3. Note bodies
  const bodies = await localStore.getArray<LocalNoteBody>(LOCAL_STORAGE_KEYS.noteBodies)
  const bodyGone = goneFrom(LOCAL_STORAGE_KEYS.noteBodies)
  for (const body of bodies) {
    if (body.__synced || alreadyThere(body.id)) {
      syncedBodyIds.add(body.id)
      continue
    }
    if (await bodyGone(body)) continue
    if (heldNoteIds.has(body.note_id)) {
      result.heldForEncryption = (result.heldForEncryption ?? 0) + 1
      continue
    }
    try {
      const { __synced: _s, ...rest } = withCachedEdits(body, cached.get(body.id))
      const folderId = folderOfLocalNote.get(rest.note_id) ?? String(cached.get(rest.note_id)?.folder_id ?? '')
      const sealed = undecided.has(folderId) ? null : await sealLocalRowForAccount(rest, ['label', 'content'], account, secureFolderIds.has(folderId), cached.get(body.id))
      if (!sealed) {
        result.heldForEncryption = (result.heldForEncryption ?? 0) + 1
        continue
      }
      await send('note_bodies', sealed)
      result.pushedNoteBodies++
      syncedBodyIds.add(body.id)
    } catch (e) {
      result.errors.push({
        entity: 'note_body',
        id: body.id,
        error: (e as Error).message,
      })
    }
  }

  // 4. Bookmarks (push as unencrypted — user có thể set PIN sau)
  const bookmarks = await localStore.getArray<LocalBookmark>(LOCAL_STORAGE_KEYS.bookmarks)
  const bookmarkGone = goneFrom(LOCAL_STORAGE_KEYS.bookmarks)
  for (const bm of bookmarks) {
    if (bm.__synced) {
      syncedBookmarkIds.add(bm.id)
      continue
    }
    if (await bookmarkGone(bm)) continue
    try {
      const { __synced: _s, ...rest } = bm
      const { error } = await supabase
        .from('bookmark_backups')
        .upsert(
          { ...rest, user_id: userId, encrypted: false, payload_iv: null, payload_ciphertext: null },
          { onConflict: 'id' },
        )
      if (error) throw error
      result.pushedBookmarks++
      syncedBookmarkIds.add(bm.id)
    } catch (e) {
      result.errors.push({
        entity: 'bookmark',
        id: bm.id,
        error: (e as Error).message,
      })
    }
  }

  // 5. Calendar events
  const calendarEvents = await localStore.getArray<LocalCalendarEvent>(
    LOCAL_STORAGE_KEYS.calendarEvents,
  )
  const eventGone = goneFrom(LOCAL_STORAGE_KEYS.calendarEvents)
  for (const ev of calendarEvents) {
    if (ev.__synced || alreadyThere(ev.id)) {
      syncedCalendarIds.add(ev.id)
      continue
    }
    if (await eventGone(ev)) continue
    try {
      const { __synced: _s, ...rest } = withCachedEdits(ev, cached.get(ev.id))
      await send('calendar_events', rest)
      result.pushedCalendarEvents++
      syncedCalendarIds.add(ev.id)
    } catch (e) {
      result.errors.push({
        entity: 'calendar_event',
        id: ev.id,
        error: (e as Error).message,
      })
    }
  }

  // 6. Cleanup
  if (result.errors.length === 0) {
    // Chỉ xóa entry đã push thành công — entry mới ghi mid-push vẫn còn để retry
    await _clearSyncedEntries(
      syncedFolderIds,
      syncedNoteIds,
      syncedBodyIds,
      syncedBookmarkIds,
      syncedCalendarIds,
    )
  } else {
    // Partial success → giữ lại entry lỗi, xóa entry đã sync thành công
    await _clearSyncedEntries(
      syncedFolderIds,
      syncedNoteIds,
      syncedBodyIds,
      syncedBookmarkIds,
      syncedCalendarIds,
    )
  }

  result.durationMs = Date.now() - startedAt
  return result
}

/** Xóa riêng lẻ các entry đã sync thành công, giữ lại entry lỗi để retry sau */
async function _clearSyncedEntries(
  folderIds: Set<string>,
  noteIds: Set<string>,
  bodyIds: Set<string>,
  bookmarkIds: Set<string>,
  calendarIds: Set<string>,
): Promise<void> {
  const [folders, notes, bodies, bookmarks, calEvents] = await Promise.all([
    localStore.getArray<LocalFolder>(LOCAL_STORAGE_KEYS.folders),
    localStore.getArray<LocalNote>(LOCAL_STORAGE_KEYS.notes),
    localStore.getArray<LocalNoteBody>(LOCAL_STORAGE_KEYS.noteBodies),
    localStore.getArray<LocalBookmark>(LOCAL_STORAGE_KEYS.bookmarks),
    localStore.getArray<LocalCalendarEvent>(LOCAL_STORAGE_KEYS.calendarEvents),
  ])

  await Promise.all([
    localStore.setArray(LOCAL_STORAGE_KEYS.folders, folders.filter((f) => !folderIds.has(f.id))),
    localStore.setArray(LOCAL_STORAGE_KEYS.notes, notes.filter((n) => !noteIds.has(n.id))),
    localStore.setArray(LOCAL_STORAGE_KEYS.noteBodies, bodies.filter((b) => !bodyIds.has(b.id))),
    localStore.setArray(LOCAL_STORAGE_KEYS.bookmarks, bookmarks.filter((b) => !bookmarkIds.has(b.id))),
    localStore.setArray(
      LOCAL_STORAGE_KEYS.calendarEvents,
      calEvents.filter((ev) => !calendarIds.has(ev.id)),
    ),
  ])
}

/**
 * Lắng nghe auth state change; trigger sync khi SIGNED_IN.
 * Gọi một lần khi khởi tạo app trong src/App.vue.
 */
export function setupAutoSyncOnLogin(
  onSyncComplete: (result: SyncResult) => void,
  onSyncError: (error: Error) => void,
): () => void {
  const { data } = supabase.auth.onAuthStateChange(async (event, session) => {
    if (event === 'SIGNED_IN' && session) {
      try {
        const result = await pushLocalToCloud()
        onSyncComplete(result)
      } catch (error) {
        onSyncError(error as Error)
      }
    }
  })
  return () => data.subscription.unsubscribe()
}
