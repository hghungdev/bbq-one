import {
  FOLDERS_CACHE_KEY,
  NOTE_BODIES_CACHE_KEY,
  NOTES_CACHE_KEY,
} from '@/constants/storage'
import { CALENDAR_EVENTS_CACHE_KEY } from '@/constants/calendar'
import type { Folder, Note, NoteBody } from '@/types'
import type { CalendarEvent } from '@/types/calendar'
import { encryptField, encryptFieldV2, isEncryptedEnvelope } from '@/utils/secureCrypto'
import { calendarEventsService } from './calendarEvents.service'
import { noteBodiesService } from './noteBodies.service'
import { notesService } from './notes.service'
import { isAuthenticated, isStillUser, getCurrentUserId } from './localFirst/authMode'
import { isPushAllowedFor } from './localFirst/dataOwner.service'
import { settlePendingKeyChanges } from './localFirst/folderKeyChanges'
import { pushShouldYield } from './localFirst/pushGate'
import { FolderSealedError, isRowMissingOnServerError, isSyncConflictError, stashConflictBackup } from '@/utils/syncConflict'
import { localStore } from './localFirst/localStore.service'
import { LOCAL_STORAGE_KEYS } from '@/types/localFirst'
import { CALENDAR_CACHE_LOCK, NOTES_CACHE_LOCK, withWebLock } from '@/utils/webLock'

export function isNoteDirty(n: Note): boolean {
  if (!n.synced_at) return true
  return new Date(n.updated_at) > new Date(n.synced_at)
}

export function isCalendarEventDirty(e: CalendarEvent): boolean {
  if (!e.synced_at) return true
  return new Date(e.updated_at) > new Date(e.synced_at)
}

/** Cùng logic isNoteDirty/isCalendarEventDirty nhưng structural — dùng được cho Note | NoteBody | CalendarEvent. */
export function isRowDirty(row: { updated_at: string; synced_at?: string | null }): boolean {
  if (!row.synced_at) return true
  return new Date(row.updated_at) > new Date(row.synced_at)
}

/**
 * Kho sau một lượt đẩy: bản vừa tải về, trừ những hàng chưa đẩy được (`pushed` còn dirty).
 * R5: hàng nào trên đĩa đã đổi so với lúc BẮT ĐẦU đẩy (`start`: id → giờ sửa) là người dùng vừa sửa / thêm / xóa trong lúc đó → theo đĩa, không so
 * giờ máy này với giờ máy chủ. U43: hàng không đổi (vừa đẩy xong, hoặc vừa thua xung đột) → theo bản máy chủ.
 */
export function mergeAfterPush<T extends { id: string; updated_at: string; synced_at?: string | null }>(fresh: T[], pushed: T[], disk: T[], start: ReadonlyMap<string, string>): T[] {
  const onDisk = new Map(disk.map((r) => [r.id, r]))
  const changed = (r: T | undefined): r is T => !!r && start.get(r.id) !== r.updated_at
  const merged = mergeFreshWithDirtyLocal(fresh, pushed, isRowDirty)
  const out = merged
    .filter((r) => onDisk.has(r.id) || !start.has(r.id))
    .map((r) => {
      const mine = onDisk.get(r.id)
      return changed(mine) ? mine : r
    })
  const seen = new Set(merged.map((r) => r.id))
  for (const r of disk) if (!seen.has(r.id) && changed(r)) out.push(r)
  return out
}

/** U40: giờ sửa từng hàng tại một thời điểm — để biết sau đó hàng nào vừa đổi. */
export function stampsOf(rows: readonly { id: string; updated_at: string }[]): Map<string, string> {
  return new Map(rows.map((r) => [r.id, r.updated_at]))
}

/**
 * Trộn dữ liệu fetch được (server, hoặc local-first store khi anonymous) với state hiện tại:
 * - row local DIRTY thắng row fresh cùng id (edit offline chưa push không bị đè)
 * - row local DIRTY không còn trong fresh vẫn được GIỮ (chờ push lại — bắt buộc cho scenario C
 *   khi fresh là mảng rỗng của anonymous mode)
 * - row local sạch → fresh thắng (giữ nguyên hành vi pull hiện tại)
 */
export function mergeFreshWithDirtyLocal<T extends { id: string }>(
  fresh: T[],
  local: T[],
  isDirty: (row: T) => boolean,
): T[] {
  const dirtyById = new Map<string, T>()
  for (const row of local) {
    if (isDirty(row)) dirtyById.set(row.id, row)
  }
  if (dirtyById.size === 0) return fresh
  const freshIds = new Set(fresh.map((r) => r.id))
  const merged = fresh.map((row) => dirtyById.get(row.id) ?? row)
  for (const row of local) {
    if (dirtyById.has(row.id) && !freshIds.has(row.id)) merged.push(row)
  }
  return merged
}

/**
 * Persist read-merge-write (N5): trước khi GHI cache, trộn snapshot in-memory của context
 * này với bản đang nằm trên đĩa (context khác có thể vừa ghi mới hơn):
 * - row đĩa DIRTY và updated_at MỚI HƠN bản của mình → bản đĩa thắng (edit mới hơn của context khác)
 * - row đĩa DIRTY không có trong snapshot của mình → GIỮ (edit offline của context khác;
 *   row sạch không có trong snapshot = mình đã xóa → drop như cũ)
 * - còn lại → snapshot của mình thắng
 */
export function mergeSnapshotWithStored<T extends { id: string; updated_at: string }>(
  snapshot: T[],
  stored: T[],
  isDirty: (row: T) => boolean,
  /**
   * C16: id mà CHÍNH context này cố ý xóa — row đĩa có id ở đây không được giữ dù dirty (không đăng nhập mọi row
   * `synced_at = null` → luôn dirty → row vừa xóa bị kéo về).
   */
  dropIds?: ReadonlySet<string>,
  /**
   * V2: bản này trên đĩa là chính bản mà cửa sổ này đọc / ghi lần gần nhất → hàng trong RAM viết tiếp từ nó, luôn thắng. Không so giờ: hàng vừa lưu xong mang giờ
   * máy chủ, bản chưa gửi trên đĩa mang giờ máy này — đồng hồ máy chạy nhanh thì bản cũ trông "mới hơn".
   */
  seen?: (row: T) => boolean,
): T[] {
  if (stored.length === 0) return snapshot
  const storedById = new Map(stored.map((r) => [r.id, r]))
  const out = snapshot.map((mine) => {
    const disk = storedById.get(mine.id)
    if (disk && !seen?.(disk) && isDirty(disk) && new Date(disk.updated_at) > new Date(mine.updated_at)) {
      return disk
    }
    return mine
  })
  const mineIds = new Set(snapshot.map((r) => r.id))
  for (const disk of stored) {
    if (mineIds.has(disk.id) || dropIds?.has(disk.id)) continue
    if (isDirty(disk)) out.push(disk)
  }
  return out
}

function bodiesForNoteSorted(all: NoteBody[], noteId: string): NoteBody[] {
  return all
    .filter((b) => b.note_id === noteId)
    .slice()
    .sort((a, b) => a.position - b.position)
}

/** R6: hàng tạo trên máy này, máy chủ chưa từng có → cập nhật không được; xếp (lại) vào kho chờ gửi để lượt sau thêm mới, không kẹt mãi trên máy. */
async function requeueIfNew<T extends Note | NoteBody | CalendarEvent>(key: string, row: T, e: unknown, account?: string): Promise<void> {
  if (row.synced_at || !isRowMissingOnServerError(e)) return
  // Vừa bị xóa trong lúc đang đẩy thì cache không còn nó → đừng làm nó sống lại. H12: hỏi và ghi trong cùng một lần giữ khóa, người đó đã ra thì vào ngăn của họ.
  await localStore.pushItem(key, { ...row, user_id: undefined, __synced: false }, { account, ifCached: row.id })
}

export const syncService = {
  /** Push dirty notes + bodies; getKey trả về null khi locked (SW không có key). */
  async syncDirtyNotesFromList(
    notes: Note[],
    noteBodies: NoteBody[],
    folders: Folder[],
    getKey: (folderId: string) => CryptoKey | null,
    /** S2C1: null/undefined = account off; key=null = bật-nhưng-locked (skip plaintext). */
    account?: { key: CryptoKey | null; kid: string } | null,
    /** T1: người có những hàng này — bản cất ghi tên người đó; phiên đổi sang người khác thì dừng. */
    userId?: string,
  ): Promise<number> {
    const byId = new Map(folders.map((f) => [f.id, f]))
    const dirtyBodyNoteIds = new Set(
      noteBodies.filter(isRowDirty).map((b) => b.note_id),
    )
    const candidates = notes.filter((n) => isNoteDirty(n) || dirtyBodyNoteIds.has(n.id))
    let count = 0
    const ts = new Date().toISOString()
    for (const n of candidates) {
      if (await pushShouldYield()) break
      if (userId && !(await isStillUser(userId))) break
      const folder = n.folder_id ? byId.get(n.folder_id) : undefined
      const key = n.folder_id ? getKey(n.folder_id) : null
      const bodies = bodiesForNoteSorted(noteBodies, n.id)
      if (folder?.is_secure) {
        const titlePlain = !isEncryptedEnvelope(n.title)
        const anyBodyPlain = bodies.some(
          (b) =>
            !isEncryptedEnvelope(b.label) || !isEncryptedEnvelope(b.content),
        )
        if ((titlePlain || anyBodyPlain) && !key) {
          continue
        }
      } else if (account) {
        const titlePlain = !isEncryptedEnvelope(n.title)
        const anyBodyPlain = bodies.some(
          (b) => !isEncryptedEnvelope(b.label) || !isEncryptedEnvelope(b.content),
        )
        if ((titlePlain || anyBodyPlain) && !account.key) {
          continue
        }
      }

      let noteLost = false
      if (isNoteDirty(n)) {
        let title = n.title
        try {
          if (folder?.is_secure && key) {
            if (!isEncryptedEnvelope(title)) title = await encryptField(title, key)
          } else if (account?.key && !isEncryptedEnvelope(title)) {
            title = await encryptFieldV2(title, account.key, account.kid)
          }
          const savedNote = await notesService.update(
            n.id,
            {
              title,
              folder_id: n.folder_id,
              tags: n.tags,
              synced_at: ts,
            },
            { row: n, background: true },
          )
          // R1: máy chủ đã có bản mới hơn của chính máy này → nhận bản đó.
          if (savedNote.title !== title) n.title = savedNote.title
          n.updated_at = savedNote.updated_at
          n.synced_at = savedNote.synced_at
          count++
        } catch (e) {
          if (isSyncConflictError(e)) {
            // S2C1.2: backup xuống chrome.storage.local — lưu bản đã mã hóa, không lưu row RAM.
            await stashConflictBackup('note', { ...n, title }, 'mine', userId)
            noteLost = true
            n.synced_at = n.updated_at
            count++
          } else {
            await requeueIfNew(LOCAL_STORAGE_KEYS.notes, { ...n, title }, e, userId)
            if (!isRowMissingOnServerError(e)) continue
          }
        }
      }

      for (const b of bodies) {
        if (!isRowDirty(b)) continue
        let label = b.label
        let content = b.content
        try {
          if (folder?.is_secure && key) {
            if (!isEncryptedEnvelope(label)) label = await encryptField(label, key)
            if (!isEncryptedEnvelope(content)) {
              content = await encryptField(content, key)
            }
          } else if (account?.key) {
            if (!isEncryptedEnvelope(label)) label = await encryptFieldV2(label, account.key, account.kid)
            if (!isEncryptedEnvelope(content)) {
              content = await encryptFieldV2(content, account.key, account.kid)
            }
          }
          const savedBody = await noteBodiesService.update(
            b.id,
            {
              label,
              content,
              synced_at: ts,
            },
            { row: b, background: true },
          )
          if (savedBody.label !== label || savedBody.content !== content) Object.assign(b, { label: savedBody.label, content: savedBody.content })
          b.updated_at = savedBody.updated_at
          b.synced_at = savedBody.synced_at
          count++
        } catch (e) {
          // Y5: ghi chú vừa thua bản nằm trong thư mục bảo mật → nội dung của nó cũng vậy.
          if (isSyncConflictError(e) || (noteLost && e instanceof FolderSealedError)) {
            await stashConflictBackup('note_body', { ...b, label, content }, 'mine', userId)
            b.synced_at = b.updated_at
            count++
            continue
          }
          await requeueIfNew(LOCAL_STORAGE_KEYS.noteBodies, { ...b, label, content }, e, userId)
          break
        }
      }
    }
    return count
  },

  /** Push dirty calendar events (created_offline/updated_offline) lên cloud. */
  async syncDirtyCalendarEventsFromList(events: CalendarEvent[], userId?: string): Promise<number> {
    const dirty = events.filter(isCalendarEventDirty)
    let count = 0
    const ts = new Date().toISOString()
    for (const ev of dirty) {
      if (await pushShouldYield()) break
      if (userId && !(await isStillUser(userId))) break
      try {
        const saved = await calendarEventsService.update(
          ev.id,
          {
            title: ev.title,
            description: ev.description,
            event_date: ev.event_date,
            is_done: ev.is_done,
            position: ev.position,
            color: ev.color,
            synced_at: ts,
          },
          { row: ev, background: true },
        )
        ev.updated_at = saved.updated_at
        ev.synced_at = saved.synced_at
        count++
      } catch (e) {
        if (isSyncConflictError(e)) {
          await stashConflictBackup('calendar', ev, 'mine', userId)
          ev.synced_at = ev.updated_at
          count++
        }
        else await requeueIfNew(LOCAL_STORAGE_KEYS.calendarEvents, ev, e, userId)
        /* network / lỗi khác: skip, retry lần sau */
      }
    }
    return count
  },

  /**
   * Service worker: đọc cache, push dirty (bỏ qua note secure plaintext nếu không có key).
   * Chỉ chạy khi đã đăng nhập — anonymous mode không có cloud để push lên.
   */
  async syncFromCache(
    /** S2C1.4: ngữ cảnh mã hóa account cho push — mọi caller thật truyền `resolveAccountForPush`
     *  (utils/accountSession). Bỏ trống = account tắt (hành vi trước S2C1.4). */
    resolveAccount?: (userId: string) => Promise<{ key: CryptoKey | null; kid: string } | null>,
  ): Promise<number> {
    if (!(await isAuthenticated())) return 0
    // N3.1: cache có thể còn dirty rows của account cũ (context cũ persist lại sau purge) —
    // không được push/stash chúng dưới session account mới.
    let userId: string
    let undecided: ReadonlySet<string | null>
    try {
      userId = await getCurrentUserId()
      if (!(await isPushAllowedFor(userId))) return 0
      undecided = await settlePendingKeyChanges(userId) // W1: có thể đổi kho → trước khi đọc kho ở dưới
    } catch {
      return 0
    }
    const {
      [NOTES_CACHE_KEY]: raw,
      [FOLDERS_CACHE_KEY]: foldersRaw,
      [NOTE_BODIES_CACHE_KEY]: bodiesRaw,
      [CALENDAR_EVENTS_CACHE_KEY]: calRaw,
    } = await chrome.storage.local.get([
      NOTES_CACHE_KEY,
      FOLDERS_CACHE_KEY,
      NOTE_BODIES_CACHE_KEY,
      CALENDAR_EVENTS_CACHE_KEY,
    ])
    const notes = Array.isArray(raw) ? (raw as Note[]) : []
    const folders = Array.isArray(foldersRaw) ? (foldersRaw as Folder[]) : []
    const noteBodies = Array.isArray(bodiesRaw) ? (bodiesRaw as NoteBody[]) : []
    const calendarEvents = Array.isArray(calRaw) ? (calRaw as CalendarEvent[]) : []

    const start = stampsOf([...notes, ...noteBodies, ...calendarEvents])
    let count = 0
    if (notes.length > 0) {
      // Không xác định được trạng thái → fail-closed: bỏ qua row plaintext, row đã mã hóa vẫn push.
      const account = resolveAccount
        ? await resolveAccount(userId).catch(() => ({ key: null, kid: 'k1' }))
        : null
      count += await this.syncDirtyNotesFromList(
        undecided.size > 0 ? notes.filter((n) => !undecided.has(n.folder_id)) : notes,
        noteBodies,
        folders,
        () => null,
        account,
        userId,
      )
    }
    if (calendarEvents.length > 0) {
      count += await this.syncDirtyCalendarEventsFromList(calendarEvents, userId)
    }

    if (count === 0) return 0

    try {
      const [freshNotes, freshBodies, freshCalendar] = await Promise.all([
        notesService.getAll(),
        noteBodiesService.getAll(),
        calendarEventsService.getAll(),
      ])
      // N5: snapshot đầu-sync đã cũ — đọc lại đĩa để không đè edit UI vừa persist trong lúc push.
      const settle = async <T extends Note | NoteBody | CalendarEvent>(key: string, fresh: T[], rows: T[]): Promise<void> => {
        const disk = (await chrome.storage.local.get(key))[key]
        // Đăng xuất / đổi tài khoản trong lúc đang đẩy → kho giờ là của người khác, không ghi vào.
        if (!(await isAuthenticated()) || !(await isPushAllowedFor(userId))) return
        await chrome.storage.local.set({
          [key]: Array.isArray(disk) ? mergeAfterPush(fresh, rows, disk as T[], start) : mergeFreshWithDirtyLocal(fresh, rows, isRowDirty),
        })
      }
      await withWebLock(NOTES_CACHE_LOCK, async () => {
        await settle(NOTES_CACHE_KEY, freshNotes, notes)
        await settle(NOTE_BODIES_CACHE_KEY, freshBodies, noteBodies)
      })
      await withWebLock(CALENDAR_CACHE_LOCK, () => settle(CALENDAR_EVENTS_CACHE_KEY, freshCalendar, calendarEvents))
    } catch {
      /* offline */
    }
    return count
  },
}
