import { CALENDAR_EVENTS_CACHE_KEY } from '@/constants/calendar'
import { BBQ_ACCOUNT_ROWS_KEY, BBQ_AUTH_LOGGED_IN_KEY, BBQ_DATA_OWNER_USER_ID_KEY, BBQ_FOREIGN_STASH_KEY, BBQ_OLD_ROWS_KEY, BOOKMARKS_CACHE_KEY, FOLDERS_CACHE_KEY, NOTE_BODIES_CACHE_KEY, NOTES_CACHE_KEY } from '@/constants/storage'
import { rememberFormerSalts } from '@/services/formerSalts.service'
import { knewBefore } from '@/services/guardedUpdate'
import { LOCAL_STORAGE_KEYS } from '@/types/localFirst'
import type { LocalBookmark, LocalCalendarEvent, LocalFolder, LocalNote, LocalNoteBody } from '@/types/localFirst'
import { isEncryptedEnvelope } from '@/utils/secureCrypto'
import { BBQ_CONFLICT_BACKUPS_KEY, type ConflictBackupEntry } from '@/utils/syncConflict'
import { CALENDAR_CACHE_LOCK, CONFLICT_BACKUPS_LOCK, LOCAL_STORE_LOCK, NOTES_CACHE_LOCK, withWebLock } from '@/utils/webLock'
import { CACHED_KEYS, hasRows, joinStash, notSynced, unsentRow } from './dataOwner.service'
import { emptyStash, readStashMap, type CachedRow, type ForeignStash } from './foreignStash'
import { secureFoldersInUse } from './secureFoldersInUse'

/**
 * QC10: phần có từ trước khi app biết ghi kho là của ai (≤ 2.5.1) mà không có gì cho biết ai viết. Cất riêng: không xóa, không hiện, không gửi, không đưa cho ai.
 * Sir quyết (2026-12-29): đăng nhập đúng tài khoản dùng máy gần nhất chỉ chứng minh người đó là ai, không chứng minh họ viết những thứ này → chưa có đường lấy lại, tới khi có
 * cách xác minh. Đừng thêm nơi đọc khóa này mà không có quyết định mới.
 */
interface OldRows extends ForeignStash {
  /** Tài khoản dùng kho này gần nhất ('' = không biết) — ghi lại cho cách xác minh sau này, không phải là chủ. */
  last: string
  /** Bản xung đột của lúc chưa đăng nhập, hoặc không ghi chủ mà cũng không có gì để suy ra: không rõ của ai. */
  conflicts: ConflictBackupEntry[]
  /** Người đã bấm × ở dòng báo ('' = lúc chưa đăng nhập). */
  hiddenFor?: string[]
}
type Row = CachedRow & { created_at?: string; user_id?: string; folder_id?: string | null; note_id?: string; title?: string; label?: string; content?: string }

const KEYS = LOCAL_STORAGE_KEYS
const WAITING = [KEYS.notes, KEYS.noteBodies, KEYS.folders, KEYS.bookmarks, KEYS.calendarEvents]
/** Cùng thứ tự với settleDataOwner: không lượt ghi nào chen vào giữa. */
const alone = (fn: () => Promise<void>): Promise<void> =>
  withWebLock(NOTES_CACHE_LOCK, () => withWebLock(CALENDAR_CACHE_LOCK, () => withWebLock(LOCAL_STORE_LOCK, () => withWebLock(CONFLICT_BACKUPS_LOCK, fn))))

/**
 * Ngay sau khi nâng cấp, trước khi có ai đọc hay viết thêm: định đoạt kho cũ MỘT lần, bằng MỘT lần ghi. Từ đó kho nào cũng có dấu, không còn trạng thái "không rõ của ai" để chữ
 * mới rơi vào. Gọi bao nhiêu lần, từ cửa sổ nào hay service worker cũng được.
 * - Chưa tài khoản nào dùng máy này → của lúc chưa đăng nhập, giữ nguyên.
 * - Cờ đăng nhập còn bật (lần cuối app chạy, họ đang đăng nhập) → của người đó. Phải xét trước khi cờ tắt (auth.init thấy hết phiên là tắt).
 * - Đã đăng xuất → cái gì chắc là do họ VIẾT thì vào ngăn của họ, còn lại cất riêng (bản trên mây không bị đụng tới), kho mới bắt đầu trống.
 */
export async function settleOldStore(): Promise<void> {
  if ((await chrome.storage.local.get(BBQ_ACCOUNT_ROWS_KEY))[BBQ_ACCOUNT_ROWS_KEY] === undefined) await alone(divide)
}

async function divide(): Promise<void> {
  const all = await chrome.storage.local.get([BBQ_ACCOUNT_ROWS_KEY, BBQ_DATA_OWNER_USER_ID_KEY, BBQ_AUTH_LOGGED_IN_KEY, BBQ_CONFLICT_BACKUPS_KEY, ...WAITING, ...CACHED_KEYS, FOLDERS_CACHE_KEY])
  if (all[BBQ_ACCOUNT_ROWS_KEY] !== undefined) return // cửa sổ khác vừa làm xong
  const rows = <T = Row>(key: string): T[] => (Array.isArray(all[key]) ? (all[key] as T[]) : [])
  // Bản ≤ 1.3.1 chưa ghi tên chủ, nhưng hàng tải từ máy chủ có mang.
  const last = (all[BBQ_DATA_OWNER_USER_ID_KEY] as string | undefined) || [...CACHED_KEYS, FOLDERS_CACHE_KEY].flatMap((key) => rows(key)).find((r) => r.user_id)?.user_id
  // QC11: bản 2.5.0 cất bản xung đột mà không ghi chủ. Nó chỉ cất lúc đang gửi cho người đăng nhập, và xóa hết khi đổi người → chắc của tài khoản đó. Ghi tên ngay lúc này: để trống
  // thì về sau thành "của ai đang đăng nhập".
  const before = rows<ConflictBackupEntry>(BBQ_CONFLICT_BACKUPS_KEY)
  const backups = before.map((e) => (e?.owner === undefined ? { ...e, owner: (e?.row?.user_id as string | undefined) || last } : e))
  const conflicts = backups.filter((e) => e.owner === (last ? '' : undefined))
  const setAside = (unclear: ForeignStash): Record<string, unknown> => ({
    ...(hasRows(unclear) || conflicts.length > 0 ? { [BBQ_OLD_ROWS_KEY]: { ...unclear, conflicts, last: last ?? '' } satisfies OldRows } : {}),
    ...(before.length > 0 ? { [BBQ_CONFLICT_BACKUPS_KEY]: backups.filter((e) => !conflicts.includes(e)) } : {}),
  })
  if (!last) return chrome.storage.local.set({ ...setAside(emptyStash()), [BBQ_ACCOUNT_ROWS_KEY]: '' })
  if (all[BBQ_AUTH_LOGGED_IN_KEY] === true) return chrome.storage.local.set({ ...setAside(emptyStash()), [BBQ_ACCOUNT_ROWS_KEY]: last })

  const cached = Object.fromEntries(CACHED_KEYS.map((key) => [key, rows(key).filter(unsentRow)]))
  /**
   * H4: ghi chú là của tài khoản chưa có nghĩa là phần SỬA chưa gửi cũng do họ viết. Ở 2.5.0, mất mạng thì ghi chú trên mây của người vừa đăng xuất vẫn hiện và sửa được, để lại trên đĩa
   * đúng hình dạng như khi chủ tự sửa. Đưa về là ghi đè bản trên mây bằng chữ của người khác. Nên chỉ tin khi có dấu vết là viết lúc ĐANG đăng nhập:
   * - sổ lượt gửi (có từ 2.5.1, ghi trước mỗi lượt gửi, cả khi mất mạng) có đúng nội dung này;
   * - là bản mã: phải mở khóa được thư mục / tài khoản mới viết được. Chỉ chứng minh đúng phần chữ đó: tên ghi chú là bản mã thì người không có khóa vẫn đổi được thư mục và thẻ (H11), nên với ghi
   *   chú có sẵn không tính; giờ của nó trùng với phần nội dung vừa được chứng minh thì là do lần lưu đó đổi;
   * - gõ tiếp vào hàng mới tạo mà kho chờ gửi còn y như lúc tạo: bản cũ sửa lúc đang đăng nhập thì chỉ ghi cache, sửa lúc chưa đăng nhập mới đổi cả kho chờ.
   */
  const proof = new Set<string>()
  const asCreated = new Map([...rows(KEYS.notes), ...rows(KEYS.noteBodies)].filter((r) => r.updated_at === r.created_at).map((r) => [r.id, r]))
  const isSealed = (v: string | undefined): boolean => isEncryptedEnvelope(v ?? '')
  const savedAt = new Set<string>()
  for (const [key, table] of [[NOTE_BODIES_CACHE_KEY, 'note_bodies'], [NOTES_CACHE_KEY, 'notes'], [CALENDAR_EVENTS_CACHE_KEY, 'calendar_events']] as const) {
    for (const r of cached[key]) {
      const first = asCreated.get(r.id)
      const sealed = table === 'note_bodies' ? isSealed(r.content) && (!r.label || isSealed(r.label)) : table === 'notes' && ((!!first && isSealed(r.title)) || savedAt.has(`${r.id} ${r.updated_at}`))
      if (sealed || (first && new Date(r.updated_at) > new Date(first.updated_at)) || (await knewBefore(table, r.id, r))) {
        proof.add(r.id)
        if (r.note_id) savedAt.add(`${r.note_id} ${r.updated_at}`)
      }
    }
  }
  const fromServer = (r: Row): boolean => !!r.user_id || !!r.synced_at
  const editedSignedOut = (key: string): Row[] => rows(key).filter((r) => r.updated_at !== r.created_at)
  /** Ghi chú mới mà có người đã sửa lúc CHƯA đăng nhập: chữ trong đó có thể của hai người, cả ghi chú không còn chắc của ai. */
  const mixed = new Set([...editedSignedOut(KEYS.notes).map((n) => n.id), ...editedSignedOut(KEYS.noteBodies).map((b) => b.note_id)])
  const foldersHere = new Set([...rows(FOLDERS_CACHE_KEY).filter((f) => !f.user_id), ...rows(KEYS.folders)].map((f) => f.id))
  const [notes, bodies] = [[...cached[NOTES_CACHE_KEY], ...rows(KEYS.notes)], [...cached[NOTE_BODIES_CACHE_KEY], ...rows(KEYS.noteBodies)]]
  /** Chắc của tài khoản. Hàng mới thì còn phải nằm trong thư mục / ghi chú chỉ có trên máy chủ. */
  const sure = new Set<string>()
  const typedIn = new Set(bodies.filter((b) => proof.has(b.id)).map((b) => b.note_id))
  const newNotes = new Set(notes.filter((n) => !fromServer(n)).map((n) => n.id))
  for (const n of notes) if (fromServer(n) ? proof.has(n.id) : !!n.folder_id && !foldersHere.has(n.folder_id) && !mixed.has(n.id) && (proof.has(n.id) || typedIn.has(n.id))) sure.add(n.id)
  for (const b of bodies) if (fromServer(b) ? proof.has(b.id) : newNotes.has(b.note_id!) ? sure.has(b.note_id!) : proof.has(b.id)) sure.add(b.id)
  for (const e of cached[CALENDAR_EVENTS_CACHE_KEY]) if (fromServer(e) && proof.has(e.id)) sure.add(e.id)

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
  const back = secureFoldersInUse(rows<LocalFolder & { user_id?: string }>(FOLDERS_CACHE_KEY).filter((f) => f.user_id), { [KEYS.notes]: theirs.notes, [KEYS.noteBodies]: theirs.noteBodies, ...theirs.cached, [NOTES_CACHE_KEY]: [...theirs.cached![NOTES_CACHE_KEY], ...rows(NOTES_CACHE_KEY).filter((n) => !unsentRow(n))] }, last)
  theirs.folders = [...theirs.folders, ...back.filter((f) => !theirs.folders.some((x) => x.id === f.id))]
  const stashMap = await readStashMap()
  if (hasRows(theirs)) stashMap[last] = joinStash(theirs, stashMap[last])
  await rememberFormerSalts([...rows<LocalFolder>(FOLDERS_CACHE_KEY), ...rows<LocalFolder>(KEYS.folders)])
  await chrome.storage.local.set({
    [BBQ_FOREIGN_STASH_KEY]: stashMap,
    ...setAside(unclear),
    ...Object.fromEntries([...WAITING, ...CACHED_KEYS, FOLDERS_CACHE_KEY, BOOKMARKS_CACHE_KEY].map((key) => [key, []])),
    [BBQ_ACCOUNT_ROWS_KEY]: '',
  })
}

async function read(): Promise<OldRows | null> {
  const raw: unknown = (await chrome.storage.local.get(BBQ_OLD_ROWS_KEY))[BBQ_OLD_ROWS_KEY]
  return typeof raw === 'object' && raw !== null ? (raw as OldRows) : null
}

/** Máy này còn phần cũ chưa rõ của ai không? `hidden`: người xem đã bấm ×, chỉ còn hiện trong Cài đặt. `viewer`: id tài khoản đang đăng nhập, '' = chưa đăng nhập. */
export async function oldRowsNotice(viewer: string): Promise<{ hidden: boolean } | null> {
  const old = await read()
  return old && { hidden: old.hiddenFor?.includes(viewer) ?? false }
}

export async function hideOldRowsNotice(viewer: string): Promise<void> {
  await withWebLock(LOCAL_STORE_LOCK, async () => {
    const old = await read()
    if (old) await chrome.storage.local.set({ [BBQ_OLD_ROWS_KEY]: { ...old, hiddenFor: [...new Set([...(old.hiddenFor ?? []), viewer])] } })
  })
}
