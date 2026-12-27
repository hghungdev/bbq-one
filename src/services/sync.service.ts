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
import { isAuthenticated, getCurrentUserId } from './localFirst/authMode'
import { isPushAllowedFor } from './localFirst/dataOwner.service'
import { isSyncConflictError, stashConflictBackup } from '@/utils/syncConflict'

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
 * Trộn dữ liệu fetch được (server, hoặc local-first store khi anonymous) với state hiện tại:
 * - row local DIRTY thắng row fresh cùng id (edit offline chưa push không bị đè)
 * - row local DIRTY không còn trong fresh vẫn được GIỮ (chờ push lại — bắt buộc cho scenario C
 *   khi fresh là mảng rỗng của anonymous mode)
 * - row local sạch → fresh thắng (giữ nguyên hành vi pull hiện tại)
 */
/**
 * U43: hàng trên đĩa y hệt hàng vừa đẩy xong hoặc vừa thua xung đột trong lượt này (cùng giờ sửa) → coi là đã đồng bộ. Trước đây nó thắng bản
 * máy chủ, kẹt "chưa đồng bộ" mãi, và lần gõ sau đè lên chữ của máy khác. Người dùng sửa tiếp trong lúc đẩy → giờ sửa khác → vẫn giữ.
 */
export function settleStored<T extends { id: string; updated_at: string; synced_at?: string | null }>(stored: T[], pushed: Map<string, string>, after: T[]): T[] {
  const settled = new Set(after.filter((r) => pushed.has(r.id) && !isRowDirty(r)).map((r) => r.id))
  return stored.map((r) => (settled.has(r.id) && pushed.get(r.id) === r.updated_at ? { ...r, synced_at: r.updated_at } : r))
}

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
): T[] {
  if (stored.length === 0) return snapshot
  const storedById = new Map(stored.map((r) => [r.id, r]))
  const out = snapshot.map((mine) => {
    const disk = storedById.get(mine.id)
    if (disk && isDirty(disk) && new Date(disk.updated_at) > new Date(mine.updated_at)) {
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

export const syncService = {
  /** Push dirty notes + bodies; getKey trả về null khi locked (SW không có key). */
  async syncDirtyNotesFromList(
    notes: Note[],
    noteBodies: NoteBody[],
    folders: Folder[],
    getKey: (folderId: string) => CryptoKey | null,
    /** S2C1: null/undefined = account off; key=null = bật-nhưng-locked (skip plaintext). */
    account?: { key: CryptoKey | null; kid: string } | null,
  ): Promise<number> {
    const byId = new Map(folders.map((f) => [f.id, f]))
    const dirtyBodyNoteIds = new Set(
      noteBodies.filter(isRowDirty).map((b) => b.note_id),
    )
    const candidates = notes.filter((n) => isNoteDirty(n) || dirtyBodyNoteIds.has(n.id))
    let count = 0
    const ts = new Date().toISOString()
    for (const n of candidates) {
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
            { row: n, retryIfTouchedByBody: true },
          )
          n.updated_at = savedNote.updated_at
          n.synced_at = savedNote.synced_at
          count++
        } catch (e) {
          if (isSyncConflictError(e)) {
            // S2C1.2: backup xuống chrome.storage.local — lưu bản đã mã hóa, không lưu row RAM.
            await stashConflictBackup('note', { ...n, title })
            n.synced_at = n.updated_at
            count++
          } else {
            continue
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
            { row: b },
          )
          b.updated_at = savedBody.updated_at
          b.synced_at = savedBody.synced_at
          count++
        } catch (e) {
          if (isSyncConflictError(e)) {
            await stashConflictBackup('note_body', { ...b, label, content })
            b.synced_at = b.updated_at
            count++
            continue
          }
          break
        }
      }
    }
    return count
  },

  /** Push dirty calendar events (created_offline/updated_offline) lên cloud. */
  async syncDirtyCalendarEventsFromList(events: CalendarEvent[]): Promise<number> {
    const dirty = events.filter(isCalendarEventDirty)
    let count = 0
    const ts = new Date().toISOString()
    for (const ev of dirty) {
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
          { row: ev },
        )
        ev.updated_at = saved.updated_at
        ev.synced_at = saved.synced_at
        count++
      } catch (e) {
        if (isSyncConflictError(e)) {
          await stashConflictBackup('calendar', ev)
          ev.synced_at = ev.updated_at
          count++
        }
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
    try {
      userId = await getCurrentUserId()
      if (!(await isPushAllowedFor(userId))) return 0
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

    const pushed = new Map([...notes, ...noteBodies, ...calendarEvents].filter(isRowDirty).map((r) => [r.id, r.updated_at]))
    let count = 0
    if (notes.length > 0) {
      // Không xác định được trạng thái → fail-closed: bỏ qua row plaintext, row đã mã hóa vẫn push.
      const account = resolveAccount
        ? await resolveAccount(userId).catch(() => ({ key: null, kid: 'k1' }))
        : null
      count += await this.syncDirtyNotesFromList(
        notes,
        noteBodies,
        folders,
        () => null,
        account,
      )
    }
    if (calendarEvents.length > 0) {
      count += await this.syncDirtyCalendarEventsFromList(calendarEvents)
    }

    if (count === 0) return 0

    try {
      const [freshNotes, freshBodies, freshCalendar] = await Promise.all([
        notesService.getAll(),
        noteBodiesService.getAll(),
        calendarEventsService.getAll(),
      ])
      // N5: snapshot đầu-sync đã cũ — đọc lại đĩa để không đè edit UI vừa persist trong lúc push.
      const disk = await chrome.storage.local.get([
        NOTES_CACHE_KEY,
        NOTE_BODIES_CACHE_KEY,
        CALENDAR_EVENTS_CACHE_KEY,
      ])
      const diskNotes = Array.isArray(disk[NOTES_CACHE_KEY]) ? (disk[NOTES_CACHE_KEY] as Note[]) : []
      const diskBodies = Array.isArray(disk[NOTE_BODIES_CACHE_KEY])
        ? (disk[NOTE_BODIES_CACHE_KEY] as NoteBody[])
        : []
      const diskCal = Array.isArray(disk[CALENDAR_EVENTS_CACHE_KEY])
        ? (disk[CALENDAR_EVENTS_CACHE_KEY] as CalendarEvent[])
        : []
      await chrome.storage.local.set({
        [NOTES_CACHE_KEY]: mergeSnapshotWithStored(
          mergeFreshWithDirtyLocal(freshNotes, notes, isRowDirty),
          settleStored(diskNotes, pushed, notes),
          isRowDirty,
        ),
        [NOTE_BODIES_CACHE_KEY]: mergeSnapshotWithStored(
          mergeFreshWithDirtyLocal(freshBodies, noteBodies, isRowDirty),
          settleStored(diskBodies, pushed, noteBodies),
          isRowDirty,
        ),
        [CALENDAR_EVENTS_CACHE_KEY]: mergeSnapshotWithStored(
          mergeFreshWithDirtyLocal(freshCalendar, calendarEvents, isRowDirty),
          settleStored(diskCal, pushed, calendarEvents),
          isRowDirty,
        ),
      })
    } catch {
      /* offline */
    }
    return count
  },
}
