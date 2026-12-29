import { defineStore } from 'pinia'
import { computed, ref, shallowRef } from 'vue'
import { NOTE_BODIES_CACHE_KEY, NOTES_CACHE_KEY } from '@/constants/storage'
import { putAwayLate } from '@/services/localFirst/dataOwner.service'
import { storeOpenedFor, STORE_OWNER_KEYS, storeOwner } from '@/services/localFirst/foreignStash'
import { knewBefore } from '@/services/guardedUpdate'
import { rememberNoteBase } from '@/services/ownWrites.service'
import { trackRowsOwner } from '@/services/localFirst/rowsOwner'
import { noteBodiesService } from '@/services/noteBodies.service'
import { notesService } from '@/services/notes.service'
import {
  localFoldersService,
  localNoteBodiesService,
  localNotesService,
} from '@/services/localFirst/localNotes.service'
import { useFoldersStore } from '@/stores/folders'
import { useSecureFolderStore } from '@/stores/secureFolder'
import { useAccountCryptoStore } from '@/stores/accountCrypto'
import { useAuthStore } from '@/stores/auth'
import type { Folder, Note, NoteBody } from '@/types'
import { decryptField, encryptField, encryptFieldV2, isEncryptedEnvelope, isFolderEnvelope, openSealedText } from '@/utils/secureCrypto'
import { withTimeout } from '@/utils/withTimeout'
import { isNetworkError, isSessionGoneError } from '@/utils/networkErrors'
import { FolderSealedError, isSyncConflictError, nextLocalUpdatedAt, stashConflictBackup } from '@/utils/syncConflict'
import { scheduleAutoSync } from '@/services/autoSync.service'
import { isOnline } from '@/services/networkReachability.service'
import { isRowDirty, mergeFreshWithDirtyLocal, mergeSnapshotWithStored, stampsOf } from '@/services/sync.service'
import { useUndoToastStore } from '@/stores/undoToast'
import { useLangStore } from '@/stores/uiLang'
import { safeCacheWrite } from '@/utils/cacheWrite'
import { sealSecureRowsForCache } from '@/utils/secureCache'
import { indexBodiesByNote } from '@/utils/noteBodyIndex'
import { filterNotesByText } from '@/utils/noteSearch'
import { sameRows } from '@/utils/rowsEqual'
import { textCovers, escapeHtml } from '@/utils/text'
import { NOTES_CACHE_LOCK, withWebLock } from '@/utils/webLock'
import { saveNoteDraft, type DraftRef, type NoteDraft } from '@/services/noteDraft.service'

const NETWORK_LOAD_MS = 12_000

/**
 * U40: hàng được tạo hoặc lưu xong TRONG LÚC lượt tải còn chạy → bản tải về là bản chụp cũ, không được đè lên hay làm biến mất. Cố ý không
 * so "bản nào mới hơn": bản thua khi xung đột cũng có giờ mới hơn mà vẫn phải nhường bản của máy chủ.
 */
function changedSince(before: Map<string, string>, row: { id: string; updated_at: string }): boolean {
  return before.get(row.id) !== row.updated_at
}

/**
 * S2C1.6: đã đăng nhập mà CHƯA biết account có mã hóa không → ghi được nhưng GIỮ LẠI ở máy (không
 * gọi server; tạo mới → local-first). Đường push fail-closed khi chưa biết (S2C1.4) nên không gì
 * lên server dạng rõ; biết rồi mới đẩy (có key → v2). S2C1.5 chặn hẳn → user KHÔNG bật mã hóa mất
 * quyền sửa mỗi khi lần kiểm tra trạng thái lỗi.
 */
const HOLD_LOCAL = new Error('Encryption status unknown — change kept on this device')
function holdWritesLocal(): boolean {
  return !useAccountCryptoStore().fetched && useAuthStore().isAuthenticated
}

/**
 * QC1: hàng chưa từng lên máy chủ (tạo lúc mất mạng / máy chủ lỗi, còn chờ đẩy). Cập nhật thẳng sẽ bị trả "không có hàng" → sửa trên máy,
 * đồng bộ đẩy sau.
 */
function awaitingFirstPush(row: { synced_at: string | null }): boolean {
  return !row.synced_at && useAuthStore().isAuthenticated
}

/**
 * Máy chủ báo thiếu hàng cha (23503) vì thư mục chứa nó còn nằm trên máy chờ đẩy → cũng tạo trên máy, đồng bộ đẩy theo đúng thứ tự. Không có trong kho
 * chờ = đã bị xóa ở máy khác → để lỗi hiện ra.
 */
async function parentNotPushed(e: unknown, folderId: string | null): Promise<boolean> {
  return (e as { code?: unknown } | null)?.code === '23503' && (await localFoldersService.getAll()).some((f) => f.id === folderId)
}

/** Không phải máy chủ từ chối, mà là chưa gửi được lúc này → giữ trên máy, đồng bộ gửi sau. */
const sendLater = (e: unknown): boolean =>
  e === HOLD_LOCAL || e instanceof FolderSealedError || !isOnline() || isNetworkError(e) || isSessionGoneError(e)

/** A6: thêm hàng vừa tạo. Lượt tải xong giữa chừng, hoặc cửa sổ khác, có thể đã mang nó về rồi: không thêm lần hai, bản nào mới hơn thì giữ. */
function withRow<T extends Note | NoteBody>(rows: T[], row: T): T[] {
  const here = rows.find((r) => r.id === row.id)
  if (here && (isRowDirty(here) || new Date(here.updated_at) > new Date(row.updated_at))) return rows
  return [row, ...rows.filter((r) => r.id !== row.id)]
}

/** S2C1.6: key lúc bắt đầu mutation còn là key hiện tại? lockNow chạy xong giữa chừng → không. */
function keyStillHeld(key: CryptoKey): boolean {
  return useAccountCryptoStore().getContentKey() === key
}

/** S2C1: row NGOÀI secure folder + account bật → phải có K_content mới được mutate. */
function requireAccountKey(): { key: CryptoKey; kid: string } | null {
  const account = useAccountCryptoStore()
  if (!account.isEnabled()) return null
  const key = account.getContentKey()
  if (!key) throw new Error('Account locked')
  // S2C1.3: ghi = có thao tác → gia hạn tự khóa 30'.
  account.markActivity()
  return { key, kid: account.getDekId() }
}

export const useNotesStore = defineStore('notes', () => {
  const notes = ref<Note[]>([])
  const bodies = ref<NoteBody[]>([])
  const activeNoteId = ref<string | null>(null)
  /** Body đang mở trong editor (phải thuộc activeNoteId). */
  const activeBodyId = ref<string | null>(null)
  const isDirty = ref(false)
  const loadError = ref<string | null>(null)
  const filterTag = ref<string | null>(null)
  const searchQuery = ref('')
  const searchResults = ref<Note[]>([])
  const searchLoading = ref(false)
  /** U5: Ctrl+F ở tab Notes → InlineSearch đầu cột mở + focus (tăng để kích watch). */
  const searchFocusRequest = ref(0)

  const activeNote = computed(
    () => notes.value.find((n) => n.id === activeNoteId.value) ?? null,
  )

  const activeBody = computed(
    () =>
      bodies.value.find((b) => b.id === activeBodyId.value) ?? null,
  )

  /**
   * P3: body theo ghi chú, sắp theo position — tính một lượt cho cả kho; nhóm không đổi giữ nguyên mảng (danh sách
   * không tính lại dòng của ghi chú khác). Mảng trong chỉ mục là CHỈ ĐỌC.
   */
  const bodiesByNote = computed((prev?: Map<string, readonly NoteBody[]>) => indexBodiesByNote(bodies.value, prev))

  function bodiesForNote(noteId: string): NoteBody[] {
    return (bodiesByNote.value.get(noteId) ?? []).slice()
  }

  function notesForFolder(folderId: string | null): Note[] {
    return notes.value
      .filter((n) => n.folder_id === folderId)
      .slice()
      .sort(
        (a, b) =>
          new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime(),
      )
  }

  /**
   * C16: id ghi chú + body mà context này cố ý xóa — persistCache không kéo chúng về từ đĩa (N5 giữ row dirty vắng
   * trong snapshot). Khôi phục (hoàn tác / commit lỗi) thì gỡ ra. Id là UUID không tái dùng → không cần dọn.
   */
  const removedIds = new Set<string>()
  function markRemoved(noteIds: string[], bodyIds: string[]): void {
    for (const id of [...noteIds, ...bodyIds]) removedIds.add(id)
  }

  /** P4: lần tìm mới nhất — kết quả server về muộn của lần cũ bị bỏ. */
  let searchSeq = 0

  async function runSearch(query: string): Promise<void> {
    const q = query.trim()
    const seq = ++searchSeq
    searchQuery.value = q
    if (!q) {
      searchResults.value = []
      searchLoading.value = false
      return
    }
    const setSearchResults = (list: Note[]): void => {
      searchResults.value = list
        .filter((n) => !isEncryptedEnvelope(n.title))
        .sort(
          (a, b) =>
            new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime(),
        )
    }
    // P4: RAM có đủ ghi chú (cache + kho máy) → tìm ngay trên chữ, không đọc lại kho từ đĩa.
    const fromStore = filterNotesByText(notes.value, bodiesByNote.value, q)
    setSearchResults(fromStore)
    // N11: tài khoản bật mã hóa → máy chủ chỉ có bản mã, tìm không ra gì mà lại nhận từ khóa dạng đọc được.
    if (!useAuthStore().isAuthenticated || holdWritesLocal() || useAccountCryptoStore().isEnabled()) {
      searchLoading.value = false
      return
    }
    // Đăng nhập: gộp thêm full-text server (gốc từ tiếng Anh). Lỗi → giữ kết quả RAM.
    searchLoading.value = true
    try {
      const fromApi = await notesService.searchFullText(q)
      if (seq !== searchSeq) return
      const byId = new Map<string, Note>()
      for (const n of fromApi) byId.set(n.id, n)
      for (const n of fromStore) byId.set(n.id, n)
      setSearchResults([...byId.values()])
    } catch (e) {
      console.warn('[notes] server search failed — showing local results', e)
    } finally {
      if (seq === searchSeq) searchLoading.value = false
    }
  }

  function clearSearch(): void {
    searchQuery.value = ''
    searchResults.value = []
  }

  function requestSearchFocus(): void {
    searchFocusRequest.value++
  }

  function setFilterTag(tag: string | null): void {
    if (tag && filterTag.value === tag) {
      filterTag.value = null
      return
    }
    filterTag.value = tag
  }

  /**
   * S2C1.5: persistCache chạy TUẦN TỰ. lockNow (seal → bỏ key → nạp lại RAM từ đĩa) đi qua cùng
   * hàng đợi (sealThenReloadExclusive) — không lượt persist nào chen giữa để ghi RAM plaintext
   * xuống đĩa lúc key vừa bị bỏ.
   */
  let persistQueue: Promise<unknown> = Promise.resolve()
  function runPersistExclusive<T>(fn: () => Promise<T>): Promise<T> {
    const run = persistQueue.then(fn, fn)
    persistQueue = run.catch(() => {})
    return run
  }

  const rowsOwner = trackRowsOwner()

  /** Bản của từng hàng mà cửa sổ này đọc / ghi ở kho lần gần nhất: giờ sửa + chữ. */
  const lastOnDisk = new Map<string, { at: string; text: string }>()
  function rememberDisk(noteRows: readonly Note[], bodyRows: readonly NoteBody[]): void {
    for (const n of noteRows) lastOnDisk.set(n.id, { at: n.updated_at, text: n.title })
    for (const b of bodyRows) lastOnDisk.set(b.id, { at: b.updated_at, text: b.content })
  }

  /**
   * R1: cửa sổ khác vừa ghi vào kho một bản mà cửa sổ này chưa từng thấy, và lượt ghi sắp tới sẽ thay nó → cất lại nếu có chữ riêng. Nhờ vậy mọi bản
   * bị thay ngay trên máy này đều đã được thấy hoặc đã được cất, đồng bộ nền mới dám coi bản do máy này gửi trước đó là "của mình, cũ hơn".
   */
  async function keepReplacedOnDisk(kind: 'note' | 'note_body', mine: readonly (Note | NoteBody)[], disk: readonly (Note | NoteBody)[]): Promise<void> {
    const text = (r: Note | NoteBody): string => ('title' in r ? r.title : r.content)
    const byId = new Map(mine.map((r) => [r.id, r]))
    for (const theirs of disk) {
      const own = byId.get(theirs.id)
      const known = lastOnDisk.get(theirs.id)
      if (!own || !known || theirs.updated_at === own.updated_at || theirs.updated_at === known.at) continue
      if (!isRowDirty(own) && !isRowDirty(theirs)) continue
      // Cùng luật với mergeSnapshotWithStored: bản trên đĩa chưa đồng bộ và mới hơn thì thắng.
      const diskWins = isRowDirty(theirs) && new Date(theirs.updated_at) > new Date(own.updated_at)
      if (diskWins && own.updated_at === known.at) continue
      const [gone, stays] = diskWins ? [own, theirs] : [theirs, own]
      const folderId = 'title' in gone ? gone.folder_id : notes.value.find((n) => n.id === gone.note_id)?.folder_id ?? null
      const next = await openText(folderId, text(stays)).catch(() => text(stays))
      await keepOverwritten(kind, { ...gone }, folderId, next, [known.text])
    }
  }

  /** `alreadyExclusive`: CHỈ sealThenReloadExclusive (đang giữ hàng đợi) — tránh tự chờ chính mình. */
  async function persistCache(alreadyExclusive = false): Promise<void> {
    if (alreadyExclusive !== true) {
      return runPersistExclusive(() => persistCache(true))
    }
    return withWebLock(NOTES_CACHE_LOCK, writeCache)
  }

  /**
   * D3: cửa sổ khác vừa đăng xuất trong lúc ở đây còn đang lưu nốt chữ → phần chưa gửi vào ngăn của người đó, niêm phong như khi ghi kho. Thư mục không còn trong danh sách
   * thì không biết có phải thư mục bảo mật không → coi như phải, không có khóa thì không ghi. Phiên đã là của người khác → khóa ở đây cũng của người khác, không đụng tới.
   */
  async function keepLate(): Promise<void> {
    const left = rowsOwner.name()
    const user = useAuthStore().user?.id
    if (!left || (user && user !== left)) return
    const folders = useFoldersStore()
    const account = useAccountCryptoStore()
    const accountKey = account.getContentKey()
    const sealed = await sealSecureRowsForCache({
      notes: notes.value.slice(),
      bodies: bodies.value.filter(isRowDirty),
      isSecureFolder: (id) => folders.isSecureFolder(id) || (id !== null && !folders.folders.some((f) => f.id === id)),
      getKey: useSecureFolderStore().getKey,
      account: accountKey ? { key: accountKey, kid: account.getDekId() } : null,
    })
    await putAwayLate(left, { [NOTES_CACHE_KEY]: sealed.notes, [NOTE_BODIES_CACHE_KEY]: sealed.bodies })
  }

  async function writeCache(): Promise<void> {
    // N5: đọc-merge-ghi — không đè mất edit mà context khác (popup/tab/SW) vừa persist.
    const stored = await chrome.storage.local.get([NOTES_CACHE_KEY, NOTE_BODIES_CACHE_KEY, ...STORE_OWNER_KEYS])
    // T1: kho đã sang tay người khác → hàng trong RAM (của người trước) không được xuống đó.
    if (rowsOwner.foreign(storeOwner(stored), useAuthStore().user?.id)) return keepLate()
    const diskNotes = Array.isArray(stored[NOTES_CACHE_KEY])
      ? (stored[NOTES_CACHE_KEY] as Note[])
      : []
    const diskBodies = Array.isArray(stored[NOTE_BODIES_CACHE_KEY])
      ? (stored[NOTE_BODIES_CACHE_KEY] as NoteBody[])
      : []
    // T8: bản sạch trên đĩa sắp thành "bản sửa chưa gửi" → nhớ dấu của nó (đúng dạng máy chủ giữ, kể cả khi là bản mã).
    const cleanOnDisk = new Map(diskNotes.filter((n) => !isRowDirty(n)).map((n) => [n.id, n]))
    for (const n of notes.value) {
      const from = isRowDirty(n) ? cleanOnDisk.get(n.id) : undefined
      if (from) await rememberNoteBase(from)
    }
    await keepReplacedOnDisk('note', notes.value, diskNotes)
    await keepReplacedOnDisk('note_body', bodies.value, diskBodies)
    const seen = (r: { id: string; updated_at: string }): boolean => lastOnDisk.get(r.id)?.at === r.updated_at
    notes.value = mergeSnapshotWithStored(notes.value, diskNotes, isRowDirty, removedIds, seen)
    bodies.value = mergeSnapshotWithStored(bodies.value, diskBodies, isRowDirty, removedIds, seen)

    // S1: merge có thể kéo row CIPHERTEXT từ đĩa vào RAM (context khác vừa ghi bản niêm phong)
    // → decrypt lại cho folder đang unlock, nếu không UI hiện chuỗi `retronote:1:…`.
    const secure = useSecureFolderStore()
    await secure.decryptLoadedSecureRows()
    const account = useAccountCryptoStore()
    // S2C1.5: chụp key MỘT lần cho cả overlay lẫn seal — key bị bỏ giữa chừng (logout) thì vẫn
    // seal bằng chính key đã dùng để giải mã, không để row vừa giải mã đi xuống đĩa dạng rõ.
    const accountKey = account.getContentKey()
    await account.decryptLoadedAccountRows()

    // S1: RAM giữ plaintext để hiển thị; ĐĨA chỉ được nhận envelope.
    const folders = useFoldersStore()
    const [shownNotes, shownBodies] = [notes.value.slice(), bodies.value.slice()]
    const sealed = await sealSecureRowsForCache({
      notes: shownNotes,
      bodies: shownBodies,
      isSecureFolder: folders.isSecureFolder,
      getKey: secure.getKey,
      account: accountKey ? { key: accountKey, kid: account.getDekId() } : null,
    })

    // W2: thư mục vừa được bảo mật ở nơi khác, ở đây chưa có khóa để niêm phong. Đĩa vốn đang giữ chữ CHƯA GỬI ở dạng đọc được → để nguyên tới khi mở khóa, bỏ đi là mất.
    const stays = <T extends Note | NoteBody>(out: T[], shown: T[], disk: T[]): T[] => {
      if (sealed.dropped === 0) return out
      const [written, here] = [new Set(out.map((r) => r.id)), new Set(shown.map((r) => r.id))]
      return [...out, ...disk.filter((r) => isRowDirty(r) && here.has(r.id) && !written.has(r.id))]
    }
    await secure.followUndecided(shownNotes, shownBodies)
    await safeCacheWrite(
      {
        [NOTES_CACHE_KEY]: stays(sealed.notes, shownNotes, diskNotes),
        [NOTE_BODIES_CACHE_KEY]: stays(sealed.bodies, shownBodies, diskBodies),
      },
      (e) => {
        loadError.value = e instanceof Error ? e.message : 'Cache write failed'
      },
    )
    rememberDisk(shownNotes, shownBodies)
  }

  /**
   * S2C1.5 — lockNow: trong MỘT lượt độc quyền với persistCache: seal đĩa bằng key còn sống →
   * `dropKey()` → nạp lại RAM từ đĩa (chỉ còn envelope). `finally`: persist lỗi cũng không được
   * chặn việc khóa.
   */
  async function sealThenReloadExclusive(dropKey: () => void | Promise<void>): Promise<void> {
    await runPersistExclusive(async () => {
      try {
        await persistCache(true)
      } finally {
        await dropKey()
        await readCache(true)
      }
    })
  }

  /** R5: đi chung hàng đợi với persistCache — bản vừa sửa còn đang chờ ghi xuống đĩa không bị bản cũ trên đĩa thay. */
  function hydrateFromCache(): Promise<{ notes: Note[]; bodies: NoteBody[] } | null> {
    return runPersistExclusive(() => readCache(false))
  }

  /**
   * P5: trả ảnh chụp đĩa (khi cả hai là mảng) — loadAll so để biết có cần ghi lại cache không. `replaceAll` (vừa bỏ khóa): RAM chỉ được còn bản trên
   * đĩa. Ngoài ra hàng nào người dùng vừa sửa / thêm / xóa trong lúc đang đọc thì giữ theo RAM.
   */
  async function readCache(replaceAll: boolean): Promise<{ notes: Note[]; bodies: NoteBody[] } | null> {
    const started = signOuts
    const before = { notes: stampsOf(notes.value), bodies: stampsOf(bodies.value) }
    const take = <T extends { id: string; updated_at: string }>(disk: T[], ram: T[], stamps: Map<string, string>): T[] =>
      replaceAll ? disk : mergeFreshWithDirtyLocal(disk.filter((r) => !removedIds.has(r.id)), ram, (r) => changedSince(stamps, r))
    const cached = await chrome.storage.local.get([
      NOTES_CACHE_KEY,
      NOTE_BODIES_CACHE_KEY,
      ...STORE_OWNER_KEYS,
    ])
    // T1: vừa đổi tài khoản trong lúc đang đọc, hoặc kho còn là của người khác → không nhận hàng nào.
    if (started !== signOuts) return null
    const owner = storeOwner(cached)
    if (rowsOwner.foreign(owner, useAuthStore().user?.id)) {
      forgetRows()
      return null
    }
    rowsOwner.took(owner)
    const rawNotes = cached[NOTES_CACHE_KEY] as Note[] | undefined
    const rawBodies = cached[NOTE_BODIES_CACHE_KEY] as NoteBody[] | undefined
    // P5: đĩa y hệt RAM (vd hydrate lần 2 khi mở popup) → giữ mảng RAM, danh sách không tính lại.
    if (Array.isArray(rawNotes) && rawNotes.length > 0 && !sameRows(rawNotes, notes.value)) {
      notes.value = take(rawNotes, notes.value, before.notes)
    }
    if (Array.isArray(rawBodies) && rawBodies.length > 0 && !sameRows(rawBodies, bodies.value)) {
      bodies.value = take(rawBodies, bodies.value, before.bodies)
    }
    rememberDisk(Array.isArray(rawNotes) ? rawNotes : [], Array.isArray(rawBodies) ? rawBodies : [])
    return Array.isArray(rawNotes) && Array.isArray(rawBodies)
      ? { notes: rawNotes, bodies: rawBodies }
      : null
  }

  /** U43: tăng mỗi lần đăng xuất — lượt tải bắt đầu trước đó mà về muộn thì bỏ. */
  let signOuts = 0

  /** QC1: tài khoản khác vừa đăng nhập → quên mọi hàng của người trước, không để chúng bị ghi lại vào kho của người mới. `keepFor`: đã là hàng của người này thì thôi. */
  function forgetRows(keepFor?: string): void {
    if (keepFor !== undefined && !rowsOwner.foreign(keepFor)) return
    signOuts++
    selectNote(null)
    clearSearch()
    notes.value = []
    bodies.value = []
    lastOnDisk.clear()
    forgetTyped()
    rowsOwner.forget()
    loadError.value = null
  }
  /** Đổi mỗi lần có người đăng xuất hoặc đổi người: việc bắt đầu ở phiên trước thì không còn được hiện gì hay ghi gì. */
  const sessionMark = (): number => signOuts
  /** Tăng khi khung soạn vừa buông nháp của một phiên đã hết: người đó có thể đã vào lại trong lúc máy chủ còn treo → App áp nháp ngay, không đợi lần mở sau. */
  const freedDrafts = ref(0)

  /** Trả true = danh sách đang có là đủ và mới. False = mất mạng, máy chủ lỗi, hoặc lượt này bị bỏ vì vừa đăng xuất / đổi tài khoản. */
  async function loadAll(signedOut = false): Promise<boolean> {
    if (signedOut) {
      signOuts++
      forgetTyped()
    }
    const started = signOuts
    loadError.value = null
    try {
      const disk = await hydrateFromCache()
      // S1: đĩa chỉ còn envelope — decrypt-overlay ngay cho folder đang unlock.
      // No-op khi chưa unlock (sessionKeys rỗng). PHẢI đứng TRƯỚC early-return offline.
      await useSecureFolderStore().decryptLoadedSecureRows()
      await useAccountCryptoStore().decryptLoadedAccountRows()
      if (!isOnline() && !signedOut) return false
      const before = { notes: stampsOf(notes.value), bodies: stampsOf(bodies.value) }
      const keysThen = useSecureFolderStore().sessionKeys
      const [freshNotes, freshBodies] = await withTimeout(
        Promise.all([notesService.getAll(), noteBodiesService.getAll()]),
        NETWORK_LOAD_MS,
        'Load notes timed out',
      )
      if (started !== signOuts) return false
      const vanished = (fresh: readonly unknown[], mine: readonly { synced_at?: string | null }[]): boolean => fresh.length === 0 && mine.some((r) => r.synced_at)
      if (vanished(freshNotes, notes.value) || vanished(freshBodies, bodies.value)) { // H6
        if (!(await useAuthStore().trustEmpty()) || started !== signOuts) return false
      }
      // Không đè row đang dirty (sửa offline chưa push) bằng bản server cũ.
      // U43: vừa xóa ở đây trong lúc đang tải → bản chụp cũ không được làm nó hiện lại.
      const here = new Set([...notes.value, ...bodies.value].map((r) => r.id))
      const keptNotes = freshNotes.filter((n) => !before.notes.has(n.id) || here.has(n.id))
      const keptBodies = freshBodies.filter((b) => !before.bodies.has(b.id) || here.has(b.id))
      const mergedNotes = mergeFreshWithDirtyLocal(keptNotes, notes.value, (n) => isRowDirty(n) || changedSince(before.notes, n))
      const mergedBodies = mergeFreshWithDirtyLocal(keptBodies, bodies.value, (b) => isRowDirty(b) || changedSince(before.bodies, b))
      // P5: lần tải không mang gì mới — RAM lẫn đĩa đã đúng như bản gộp → không gán lại (cả danh sách tính lại),
      // không đọc-gộp-ghi lại cả cache (7 MB ở 2.000 ghi chú) mỗi lần mở popup. Thư mục đang mở khóa: RAM là
      // bản rõ ≠ envelope → không vào nhánh này.
      if (
        disk &&
        sameRows(mergedNotes, notes.value) &&
        sameRows(mergedBodies, bodies.value) &&
        sameRows(mergedNotes, disk.notes) &&
        sameRows(mergedBodies, disk.bodies)
      ) {
        return true
      }
      notes.value = mergedNotes
      bodies.value = mergedBodies
      await useSecureFolderStore().decryptLoadedSecureRows({ stamps: stampsOf([...keptNotes, ...keptBodies]), keys: keysThen })
      await persistCache()
      return true
    } catch (e) {
      loadError.value = e instanceof Error ? e.message : 'Load notes failed'
      await hydrateFromCache()
      // S1: cache-reload trong catch cũng nạp envelope từ đĩa → overlay lại.
      await useSecureFolderStore().decryptLoadedSecureRows()
      await useAccountCryptoStore().decryptLoadedAccountRows()
      return false
    }
  }

  /** U40: đang nhập tên cho ghi chú mới (chưa có trong kho). Mỗi lần bấm ＋ là một object mới — NoteEditor nghe theo tham chiếu. */
  const newNote = ref<{ folderId: string } | null>(null)

  /**
   * U40: "＋" / Ctrl+N — mở dòng tên trong khung soạn; ghi chú chỉ được tạo khi có tên.
   * Gán `newNote` TRƯỚC khi bỏ chọn: NoteEditor (watch sync) kịp cất chữ đang gõ của ghi chú cũ.
   */
  function startNewNote(folderId: string): void {
    newNote.value = { folderId }
    activeNoteId.value = null
    activeBodyId.value = null
  }

  /** U40: NoteEditor đăng ký cách lưu mọi thứ đang gõ → nơi khác (khóa thư mục) gọi được trước khi bỏ khóa. */
  let editorFlush: (() => Promise<void>) | null = null
  /** QC1: khung soạn còn giữ chữ chưa lưu của nháp này? Không truyền nháp = còn giữ bất cứ thứ gì? */
  let editorHolds: ((draft?: DraftRef) => boolean) | null = null
  /** Y2: mọi chữ chưa lưu của thư mục này trong khung soạn, dạng đọc được. */
  let editorTyped: ((folderId: string) => NoteDraft[]) | null = null
  function setEditorFlush(fn: (() => Promise<void>) | null, holds: ((draft?: DraftRef) => boolean) | null = null, typed: ((folderId: string) => NoteDraft[]) | null = null): void {
    editorFlush = fn
    editorHolds = holds
    editorTyped = typed
  }
  const editorHoldsDraft = (draft?: DraftRef): boolean => (editorHolds?.(draft) ?? false) || (!draft && typedWaiting.value.size > 0)

  /**
   * Y2: thư mục phải khóa vì bị đổi ở nơi khác (đổi mật khẩu, bật bảo mật) trong lúc ở đây đang gõ → chữ chưa lưu nằm lại đây, không hiện, tới khi mở khóa. Người dùng tự
   * khóa hay đăng xuất thì không giữ.
   */
  const typedAside = new Map<string, Map<string, NoteDraft>>()
  /** Thư mục còn chữ chờ mở khóa — App nói cho người dùng biết. */
  const typedWaiting = shallowRef<ReadonlySet<string>>(new Set())
  function forgetTyped(folderId?: string): void {
    if (folderId === undefined) typedAside.clear()
    else typedAside.delete(folderId)
    if (typedWaiting.value.size > 0) typedWaiting.value = new Set(typedAside.keys())
  }

  /**
   * Q1: chữ đọc được của nháp có được nằm trên đĩa không? Chưa biết tài khoản có mã hóa không, hoặc phiên vừa hết và đã quên điều đó mà kho còn là của người ấy → chưa.
   */
  const plainMayStay = (): boolean => useAccountCryptoStore().fetched || (!useAuthStore().isAuthenticated && storeOpenedFor() === null)

  /** Mã hóa mọi trường của nháp rồi ghi (services/noteDraft). */
  function saveSealed(d: NoteDraft, sealer: () => ((text: string) => Promise<string>) | null, held = false): void {
    void saveNoteDraft(async () => {
      const seal = sealer()
      if (!seal) return null
      const out: NoteDraft = { ...d, ramOnly: !plainMayStay() }
      for (const field of ['title', 'base', 'content'] as const) if (d[field] !== undefined) out[field] = await seal(d[field])
      return out
    }, held)
  }

  function setAsideTyped(folderId: string, more: NoteDraft[] = [], seal = useSecureFolderStore().sealerBeforeLock(folderId)): void {
    if (seal === undefined) return
    const aside = typedAside.get(folderId) ?? new Map<string, NoteDraft>()
    for (const d of [...more, ...(editorTyped?.(folderId) ?? [])]) {
      const id = `${d.kind}:${d.bodyId ?? d.noteId}`
      if ((aside.get(id)?.at ?? '') <= d.at) aside.set(id, { ...d, folderId })
    }
    if (aside.size === 0) return
    typedAside.set(folderId, aside)
    typedWaiting.value = new Set(typedAside.keys())
    if (seal) for (const d of aside.values()) saveSealed(d, () => seal, true)
  }

  /** Vừa mở khóa → thành nháp mang khóa mới, restoreNoteDrafts áp lại như mọi nháp. */
  function releaseTyped(folderId: string): void {
    for (const d of typedAside.get(folderId)?.values() ?? []) saveSealed(d, () => sealerFor(folderId))
    forgetTyped(folderId)
  }

  /** Thư mục để quyết định niêm phong hay không: kể cả thư mục bảo mật vừa rời danh sách (S3). */
  const folderFor = (id: string | null): Folder | null => (id ? (useFoldersStore().folders.find((f) => f.id === id) ?? useFoldersStore().goneSecure?.(id) ?? null) : null)

  /**
   * QC1: cách niêm phong chữ thuộc thư mục này trước khi cất ra ngoài RAM (nháp, bản bị đè): thư mục bảo mật → khóa thư mục, tài khoản mã hóa →
   * khóa tài khoản, còn lại → để nguyên. `null` = đang khóa, không được cất.
   */
  function sealerFor(folderId: string | null): ((text: string) => Promise<string>) | null {
    if (useFoldersStore().isSecureFolder(folderId)) {
      const key = useSecureFolderStore().getKey(folderId!)
      return key && ((text) => encryptField(text, key))
    }
    const account = useAccountCryptoStore()
    if (!account.isEnabled()) return async (text) => text
    const key = account.getContentKey()
    const kid = account.getDekId()
    return key && ((text) => encryptFieldV2(text, key, kid))
  }

  /** Ngược lại của `sealerFor`. Đang khóa hoặc khác khóa → ném. */
  async function openText(folderId: string | null, text: string): Promise<string> {
    if (!isEncryptedEnvelope(text)) return text
    // Theo bản mã, không chỉ theo thư mục: chữ cất trước khi thư mục được bảo mật mang khóa tài khoản.
    const secure = useSecureFolderStore()
    const keys = useFoldersStore().isSecureFolder(folderId) && isFolderEnvelope(text) ? secure.keysFor(folderId!) : [useAccountCryptoStore().getContentKey()]
    for (const key of keys.slice(0, -1)) {
      const plain = key && (await openSealedText(text, key).catch(() => null))
      if (typeof plain === 'string') return plain
    }
    const last = keys[keys.length - 1]
    if (!last) throw new Error('Folder locked')
    return openSealedText(text, last)
  }

  /** W2: máy khác vừa đổi mật khẩu thư mục mà cửa sổ này còn giữ khóa cũ → không mở được bản trên máy chủ thì không được ghi đè lên nó. */
  async function refuseUnknownKey(folderId: string | null, there: unknown): Promise<void> {
    if (typeof there !== 'string' || !isEncryptedEnvelope(there) || !useFoldersStore().isSecureFolder(folderId)) return
    await openText(folderId, there).catch(() => {
      throw new FolderSealedError()
    })
  }

  /**
   * Y1: đổi khóa sắp ghi đè cả thư mục trên máy chủ. Hàng chưa gửi thì bản ở đây thắng → bản mà máy khác vừa viết vào đúng hàng đó được cất trước.
   */
  async function keepServerEdits(folderId: string): Promise<void> {
    const inFolder = new Set(notes.value.filter((n) => n.folder_id === folderId).map((n) => n.id))
    const edited = (r: Note | NoteBody): boolean => !!r.synced_at && isRowDirty(r)
    const mine = { notes: notes.value.filter((n) => inFolder.has(n.id) && edited(n)), bodies: bodies.value.filter((b) => inFolder.has(b.note_id) && edited(b)) }
    if (mine.notes.length + mine.bodies.length === 0) return
    const owner = storeOpenedFor()
    const [freshNotes, freshBodies] = await withTimeout(Promise.all([notesService.getAll(), noteBodiesService.getAll()]), NETWORK_LOAD_MS, 'Load notes timed out')
    const keep = async (table: 'notes' | 'note_bodies', own: Note | NoteBody, theirs: Note | NoteBody | undefined, next: string): Promise<void> => {
      if (!theirs || theirs.updated_at === own.synced_at || (await knewBefore(table, own.id, theirs))) return
      await keepOverwritten(table === 'notes' ? 'note' : 'note_body', { ...theirs }, folderId, next, [], owner)
    }
    for (const n of mine.notes) await keep('notes', n, freshNotes.find((x) => x.id === n.id), n.title)
    for (const b of mine.bodies) await keep('note_bodies', b, freshBodies.find((x) => x.id === b.id), b.content)
  }

  /**
   * Y2: máy chủ giữ bản mà khóa ở đây không mở được. Tải lại thư mục: đúng là mật khẩu đã đổi ở nơi khác (trả true) → chữ định lưu chờ mở khóa, lưu bằng khóa cũ thì không ai
   * mở được nữa. Khóa vẫn đúng, chỉ hàng đó trên máy chủ hỏng (trả false) → giữ trên máy như chưa gửi được.
   */
  async function waitsForUnlock(folderId: string, typed: NoteDraft | null): Promise<boolean> {
    const secure = useSecureFolderStore()
    const seal = secure.sealerBeforeLock(folderId)
    await useFoldersStore().loadAll()
    if (!secure.isFolderLocked(folderId)) return false
    if (typed) setAsideTyped(folderId, [typed], seal)
    return true
  }

  /** … và tải lại thư mục ngay: cửa sổ này đóng ghi chú, hỏi mật khẩu mới. */
  function learnFolders(e: unknown): void {
    if (e instanceof FolderSealedError) void useFoldersStore().loadAll()
  }

  /** Q3 (QC11): ghi chú không còn chỗ để tạo → cả tên lẫn nội dung thành một bản trong "Xung đột đồng bộ". Không cất được thì ném. */
  async function keepWholeNote(noteId: string, bodyId: string, title: string, content: string, owner: string | null = storeOpenedFor()): Promise<void> {
    const seal = sealerFor(null)
    if (!seal) throw new Error('Account locked')
    if (!(await stashConflictBackup('note_body', { id: bodyId, note_id: noteId, label: '', content: await seal(`<p>${escapeHtml(title)}</p>${content}`) }, 'mine', owner))) throw new Error('Not kept')
  }

  /**
   * Q3 (QC11): ghi chú viết ở đây, máy chủ chưa nhận, mà thư mục của nó đã bị xóa ở máy khác → không gửi được nữa, cũng không có thư mục nào để hiện nó. Cất trọn rồi mới gỡ khỏi
   * kho. Chỉ gọi khi vừa tải đủ cả ghi chú lẫn thư mục.
   */
  async function keepOrphans(): Promise<void> {
    if (!useAuthStore().isAuthenticated) return
    const folders = new Set(useFoldersStore().folders.map((f) => f.id))
    for (const note of notes.value.filter((n) => !n.synced_at && n.folder_id && !folders.has(n.folder_id) && !useFoldersStore().isSecureFolder(n.folder_id))) {
      const started = signOuts
      try {
        if (activeNoteId.value === note.id) await flushEditor(3_000) // đang gõ đúng ghi chú này
        const title = notes.value.find((n) => n.id === note.id)?.title ?? note.title
        const texts = bodiesForNote(note.id).map((b) => b.content)
        const sealed = [title, ...texts].some(isFolderEnvelope)
        if (!sealed && [title, ...texts].some(isEncryptedEnvelope)) continue // tài khoản mã hóa đang khóa → để yên trong kho
        if (!(await notesService.isGone('folders', note.folder_id!)) || !(await notesService.isGone('notes', note.id, true)) || started !== signOuts) continue
        // H10: bản mã của thư mục bảo mật đã bị xóa, mà máy này không biết thư mục đó (kho của bản ≤ 2.5.1 không giữ lại) → không mở được, nhưng phải nói ra chứ không giấu trong kho.
        if (sealed) {
          const parts = [['note', { ...note, title }], ...bodiesForNote(note.id).map((b) => ['note_body', { ...b, folder_id: note.folder_id }])] as ['note' | 'note_body', object][]
          const owner = storeOpenedFor()
          for (const [kind, row] of parts) if (!(await stashConflictBackup(kind, row, 'mine', owner))) throw new Error('Not kept')
        } else await keepWholeNote(note.id, bodiesForNote(note.id)[0]?.id ?? note.id, title, texts.join(''))
        if (activeNoteId.value === note.id) selectNote(null)
        // Chỉ gỡ khỏi máy này. Không gọi lệnh xóa của máy chủ: nhỡ kết luận sai thì bản trên đó vẫn còn.
        await localNotesService.delete(note.id)
        markRemoved([note.id], bodies.value.filter((b) => b.note_id === note.id).map((b) => b.id))
        notes.value = notes.value.filter((n) => n.id !== note.id)
        bodies.value = bodies.value.filter((b) => b.note_id !== note.id)
        await persistCache()
      } catch (e) {
        console.warn('[BBQOne] Note without a folder kept where it is:', e)
      }
    }
  }

  /**
   * Q3: `row` sắp bị ghi đè bằng `next`. Có chữ mà nơi này chưa từng thấy (khác mọi bản trong `seen`) và `next` không chứa trọn → cất lại để
   * người dùng lấy lại được. Không mở được thì cất nguyên bản mã.
   */
  async function keepOverwritten(
    kind: 'note' | 'note_body',
    row: Record<string, unknown>,
    folderId: string | null,
    next: string,
    seen: (string | undefined)[],
    /** H12: hàng này của ai — chụp trước khi chờ máy chủ. */
    owner: string | null = storeOpenedFor(),
  ): Promise<void> {
    const field = kind === 'note' ? 'title' : 'content'
    const raw = String(row[field] ?? '')
    if (raw === next || seen.includes(raw)) return // đang khóa thì so thẳng hai bản mã
    const text = await openText(folderId, raw).catch(() => null)
    if (text !== null && (seen.includes(text) || textCovers(next, text))) return
    const sealed = { ...row }
    for (const k of ['title', 'label', 'content']) {
      const v = sealed[k]
      if (typeof v !== 'string' || isEncryptedEnvelope(v)) continue
      const seal = sealerFor(folderId)
      if (!seal) return
      sealed[k] = await seal(v)
    }
    await stashConflictBackup(kind, sealed, 'theirs', owner)
  }

  /**
   * Q3: cửa sổ khác trên máy này vừa lưu (kho đổi) → nhận bản mới hơn của những hàng đang có. Không thêm, không bớt hàng; hàng đang gõ dở thì để
   * yên (lưu xong sẽ qua `keepOverwritten`). Giải mã xong mới gán → màn hình không chớp ký tự mã hóa.
   */
  async function adoptFromDisk(disk: { notes?: unknown; bodies?: unknown }): Promise<void> {
    const wanted = <T extends Note | NoteBody>(mine: T, theirs: T | undefined): theirs is T => {
      if (!theirs || theirs.updated_at === mine.updated_at) return false
      // Bản mình chưa đồng bộ, bản trên đĩa đã đồng bộ (giờ máy chủ và giờ máy không so được với nhau): bản mình từng nằm trên đĩa rồi mới bị thay = đã
      // được gửi, hoặc đã thua và được cất → theo đĩa. Chưa kịp xuống đĩa → giữ.
      if (isRowDirty(mine) && !isRowDirty(theirs)) return lastOnDisk.get(mine.id)?.at === mine.updated_at
      return new Date(theirs.updated_at) > new Date(mine.updated_at)
    }
    const diskNotes = new Map((Array.isArray(disk.notes) ? (disk.notes as Note[]) : []).map((n) => [n.id, n]))
    const diskBodies = new Map((Array.isArray(disk.bodies) ? (disk.bodies as NoteBody[]) : []).map((b) => [b.id, b]))
    for (const mine of notes.value.slice()) {
      const theirs = diskNotes.get(mine.id)
      if (!wanted(mine, theirs)) continue
      if (editorHoldsDraft({ kind: 'title', noteId: mine.id })) continue
      const title = isEncryptedEnvelope(mine.title) ? theirs.title : await openText(theirs.folder_id, theirs.title).catch(() => null)
      const i = notes.value.findIndex((n) => n.id === mine.id)
      if (title === null || i === -1 || notes.value[i].updated_at !== mine.updated_at || isEncryptedEnvelope(notes.value[i].title) !== isEncryptedEnvelope(mine.title)) continue
      notes.value[i] = { ...theirs, title }
      rememberDisk([notes.value[i]], [])
    }
    for (const mine of bodies.value.slice()) {
      const theirs = diskBodies.get(mine.id)
      if (!wanted(mine, theirs)) continue
      if (editorHoldsDraft({ kind: 'body', noteId: mine.note_id, bodyId: mine.id })) continue
      const folderId = notes.value.find((n) => n.id === mine.note_id)?.folder_id ?? null
      const open = (v: string): Promise<string> => openText(folderId, v)
      const text = isEncryptedEnvelope(mine.content)
        ? { label: theirs.label, content: theirs.content }
        : await Promise.all([open(theirs.label), open(theirs.content)]).then(([label, content]) => ({ label, content })).catch(() => null)
      const i = bodies.value.findIndex((b) => b.id === mine.id)
      if (text === null || i === -1 || bodies.value[i].updated_at !== mine.updated_at || isEncryptedEnvelope(bodies.value[i].content) !== isEncryptedEnvelope(mine.content)) continue
      if (editorHoldsDraft({ kind: 'body', noteId: mine.note_id, bodyId: mine.id })) continue
      bodies.value[i] = { ...theirs, ...text }
      rememberDisk([], [bodies.value[i]])
    }
  }
  /** Chờ tối đa `maxMs`: mạng treo không được chặn việc khóa. */
  async function flushEditor(maxMs = 3000): Promise<void> {
    if (!editorFlush) return
    await Promise.race([editorFlush().catch(() => {}), new Promise((resolve) => setTimeout(resolve, maxMs))])
  }

  /**
   * `select` (U40): gọi khi ghi chú đã có trong RAM; trả false = người dùng đã chuyển đi chỗ khác → không giật họ về ghi chú mới.
   */
  async function createNote(
    folderId: string | null,
    initialTitle = '',
    select?: (note: Note, body: NoteBody) => boolean,
    /** Id đặt trước (ghi chú đang soạn / nháp) — máy chủ, kho máy và lần thử lại đều dùng chung → không đẻ bản trùng (N8). */
    ids: { note: string; body: string } = { note: crypto.randomUUID(), body: crypto.randomUUID() },
  ): Promise<Note> {
    const secure = useSecureFolderStore()
    const folder = folderFor(folderId)
    const key =
      folderId && folder?.is_secure ? secure.getKey(folderId) : null
    if (folder?.is_secure && !key) {
      throw new Error('Folder locked')
    }
    let title = initialTitle.trim()
    let bodyLabel = ''
    let bodyContent = ''
    if (folder?.is_secure && key) {
      // U40: trước đây mã hóa chuỗi rỗng → tên gõ trong thư mục bảo mật bị mất.
      title = await encryptField(title, key)
      bodyLabel = await encryptField('', key)
      bodyContent = await encryptField('', key)
    }
    const acct = folder?.is_secure ? null : requireAccountKey()
    if (acct) {
      title = await encryptFieldV2(title, acct.key, acct.kid)
      bodyLabel = await encryptFieldV2('', acct.key, acct.kid)
      bodyContent = await encryptFieldV2('', acct.key, acct.kid)
    }
    const holdLocal = folder?.is_secure ? secure.isUndecided(folderId) : holdWritesLocal()
    const started = signOuts
    const account = storeOpenedFor() // H12: hai lượt ghi ở dưới cách nhau và cách chỗ kiểm một nhịp chờ
    let note: Note
    let bodyRow: NoteBody
    let createdOffline = false
    let halfMadeId: string | null = null
    try {
      if (holdLocal) throw HOLD_LOCAL
      note = await notesService.create({
        id: ids.note,
        title,
        folder_id: folderId,
        tags: [],
      })
      halfMadeId = note.id
      if (started !== signOuts) return note // A2: đã đăng xuất trong lúc chờ → phần nội dung không được rơi vào kho của lúc chưa đăng nhập
      // Mật khẩu thư mục vừa đổi ở nơi khác trong lúc chờ → khóa này đã bỏ; phần nội dung còn trống thì để trống, đừng niêm phong bằng nó.
      if (folder?.is_secure && secure.getKey(folderId!) !== key) bodyLabel = bodyContent = ''
      bodyRow = await noteBodiesService.create(note.id, {
        id: ids.body,
        label: bodyLabel,
        content: bodyContent,
        position: 0,
      })
    } catch (e) {
      if (started !== signOuts) throw e // T1: đã đăng xuất / đổi người trong lúc chờ → không để rơi vào kho của người sau
      if (!sendLater(e) && !(await parentNotPushed(e, folderId))) {
        // U40: ghi chú đã tạo mà phần nội dung bị từ chối → gỡ đi, không thì còn lại một ghi chú không có nội dung.
        if (halfMadeId) await notesService.delete(halfMadeId).catch(() => {})
        throw e
      }
      // Offline / network fail: ghi vào LocalFirst storage để autoSync push sau (cùng id → máy chủ lỡ có rồi thì là ghi tiếp, không thêm bản).
      // KHÔNG mất dữ liệu user vừa tạo.
      const localNote = await localNotesService.create({
        id: ids.note,
        title,
        folder_id: folderId,
        tags: [],
      }, account)
      const localBody = await localNoteBodiesService.create(localNote.id, {
        id: ids.body,
        label: bodyLabel,
        content: bodyContent,
        position: 0,
      }, account)
      note = { ...localNote, user_id: '' } as Note
      bodyRow = { ...localBody, user_id: '' } as NoteBody
      createdOffline = true
    }
    if (started !== signOuts) return note
    let storedNote = note
    let storedBody = bodyRow
    // U40: thư mục bị khóa trong lúc chờ → giữ bản mã hóa, không đưa bản rõ vào RAM.
    if (folder?.is_secure && key && secure.getKey(folderId!) === key) {
      storedNote = {
        ...note,
        title: await decryptField(note.title, key),
      }
      storedBody = {
        ...bodyRow,
        label: await decryptField(bodyRow.label, key),
        content: await decryptField(bodyRow.content, key),
      }
    } else if (acct && keyStillHeld(acct.key)) {
      // S2C1.6: chỉ khi còn đúng key — lockNow chạy xong lúc chờ mạng thì giữ bản mã hóa.
      storedNote = { ...note, title: initialTitle.trim() }
      storedBody = { ...bodyRow, label: '', content: '' }
    }
    notes.value = withRow(notes.value, storedNote)
    bodies.value = withRow(bodies.value, storedBody)
    const selected = (!acct || keyStillHeld(acct.key)) && (select?.(storedNote, storedBody) ?? true)
    if (selected) {
      activeNoteId.value = storedNote.id
      activeBodyId.value = storedBody.id
      newNote.value = null
    }
    if (createdOffline) isDirty.value = true
    else if (!select) isDirty.value = false
    await persistCache()
    if (createdOffline) scheduleAutoSync('note-create-offline')
    return storedNote
  }

  async function updateNote(
    id: string,
    updates: Partial<Pick<Note, 'title' | 'folder_id' | 'tags'>>,
    /** Q3: tên mà người dùng bắt đầu sửa từ đó. */
    base?: string,
  ): Promise<void> {
    const secure = useSecureFolderStore()
    const idx = notes.value.findIndex((n) => n.id === id)
    const prev = idx === -1 ? null : notes.value[idx]
    if (!prev) return
    const nextTitle = updates.title
    const startedAt = new Date().toISOString()
    const owner = storeOpenedFor()
    if (nextTitle !== undefined && base !== undefined && prev.title !== base) {
      await keepOverwritten('note', { ...prev }, prev.folder_id, nextTitle, [base])
    }

    const folderId =
      updates.folder_id !== undefined ? updates.folder_id : prev.folder_id
    const folder = folderFor(folderId)

    let payload: Partial<Pick<Note, 'title' | 'folder_id' | 'tags'>> = {
      ...updates,
    }

    if (folder?.is_secure) {
      const k = secure.getKey(folderId!)
      if (!k) throw new Error('Folder locked')
      if (payload.title !== undefined) {
        payload.title = await encryptField(payload.title, k)
      } else if (!isEncryptedEnvelope(prev.title)) {
        // U40: service lấy trường thiếu từ RAM (bản rõ) để gửi kèm → phải gửi sẵn bản mã hóa.
        payload.title = await encryptField(prev.title, k)
      }
    }

    let acctUpd: { key: CryptoKey; kid: string } | null = null
    if (!folder?.is_secure) {
      acctUpd = requireAccountKey()
      if (acctUpd && (payload.title !== undefined || !isEncryptedEnvelope(prev.title))) {
        payload.title = await encryptFieldV2(payload.title ?? prev.title, acctUpd.key, acctUpd.kid)
      }
    }
    const holdLocal = (folder?.is_secure ? secure.isUndecided(folderId) : holdWritesLocal()) || awaitingFirstPush(prev)

    try {
      if (holdLocal) throw HOLD_LOCAL
      const data = await notesService.update(id, payload, {
        row: prev,
        retryOnConflictWithServerState: true,
        beforeOverwrite: async (fresh) => {
          await refuseUnknownKey(folderId, fresh.title)
          if (nextTitle !== undefined) await keepOverwritten('note', fresh, prev.folder_id, nextTitle, [base, prev.title], owner)
        },
      })
      const merged: Note = { ...prev, ...data }
      // RAM có thể đã được nạp lại trong lúc chờ (lockNow / loadAll) — tìm lại theo id.
      const at = notes.value.findIndex((n) => n.id === id)

      if (at === -1) {
        // row đã rời RAM (xóa / nạp lại) — server đã cập nhật, không gán gì thêm
      } else if (folder?.is_secure) {
        const k = secure.getKey(folderId!)
        if (k) {
          notes.value[at] = {
            ...merged,
            title: await decryptField(data.title, k),
          }
        } else {
          notes.value[at] = merged
        }
      } else if (acctUpd) {
        // S2C1.6: hết key giữa chừng → RAM chỉ được nhận envelope (payload / row hiện tại).
        notes.value[at] = keyStillHeld(acctUpd.key)
          ? { ...merged, title: updates.title ?? prev.title }
          : { ...merged, title: payload.title ?? notes.value[at].title }
      } else {
        notes.value[at] = merged
      }
      isDirty.value = false
      await persistCache()
    } catch (e) {
      if (isSyncConflictError(e) || !sendLater(e)) throw e
      const typedTitle: NoteDraft | null = nextTitle === undefined ? null : { kind: 'title', noteId: id, title: nextTitle, base: base ?? prev.title, at: startedAt }
      if (e instanceof FolderSealedError && folder?.is_secure && (await waitsForUnlock(folderId!, typedTitle))) return
      const ts = nextLocalUpdatedAt(prev)
      const at = notes.value.findIndex((n) => n.id === id)
      if (at === -1) return
      // U43: thư mục vừa bị khóa trong lúc chờ mạng → giữ tên đã mã hóa (như nội dung).
      const folderKeyGone = !!prev.folder_id && isEncryptedEnvelope(payload.title ?? '') && !acctUpd && !useSecureFolderStore().getKey(prev.folder_id)
      notes.value[at] =
        folderKeyGone || (acctUpd && !keyStillHeld(acctUpd.key))
          ? { ...notes.value[at], ...payload, updated_at: ts }
          : { ...prev, ...updates, updated_at: ts }
      isDirty.value = true
      await persistCache()
      learnFolders(e)
      scheduleAutoSync('note-offline')
    }
  }

  /**
   * Chuyển note sang folder khác (v1: chỉ giữa folder thường).
   * Không hỗ trợ vào/ra secure — cần re-encrypt title+bodies (v2).
   */
  async function moveNoteToFolder(
    noteId: string,
    targetFolderId: string,
  ): Promise<void> {
    // U40: tên vừa sửa còn đang lưu → lưu xong đã, không thì lượt chuyển gửi kèm tên cũ.
    if (activeNoteId.value !== null) await flushEditor(15_000)
    const folders = useFoldersStore()
    const note = notes.value.find((n) => n.id === noteId)
    if (!note) throw new Error('Note not found')
    if (note.folder_id === targetFolderId) return

    const source = note.folder_id
      ? folders.folders.find((f) => f.id === note.folder_id)
      : null
    const target = folders.folders.find((f) => f.id === targetFolderId)
    if (!target) throw new Error('Target folder not found')
    if (source?.is_secure || target.is_secure) {
      throw new Error('SECURE_FOLDER_MOVE_UNSUPPORTED')
    }

    await updateNote(noteId, { folder_id: targetFolderId })
    if (activeNoteId.value === noteId) {
      folders.alignActiveFolderToNoteFolder(targetFolderId)
    }
  }

  async function updateBody(
    id: string,
    updates: Partial<Pick<NoteBody, 'label' | 'content'>>,
    /** Q3: chữ mà khung soạn bắt đầu từ đó. Hàng trong RAM đã khác (nơi khác vừa lưu, vừa tải về) → bản đó được cất trước khi ghi đè. */
    base?: string,
  ): Promise<void> {
    const secure = useSecureFolderStore()
    const idx = bodies.value.findIndex((b) => b.id === id)
    const prev = idx === -1 ? null : bodies.value[idx]
    if (!prev) return

    const note = notes.value.find((n) => n.id === prev.note_id)
    const folderId = note?.folder_id ?? null
    const nextContent = updates.content
    const startedAt = new Date().toISOString()
    const owner = storeOpenedFor()
    if (nextContent !== undefined && base !== undefined && prev.content !== base) {
      await keepOverwritten('note_body', { ...prev }, folderId, nextContent, [base])
    }
    const folder = folderFor(folderId)

    let payload: Partial<Pick<NoteBody, 'label' | 'content'>> = { ...updates }

    if (folder?.is_secure) {
      const k = secure.getKey(folderId!)
      if (!k) throw new Error('Folder locked')
      if (payload.label !== undefined) {
        payload.label = await encryptField(payload.label, k)
      }
      if (payload.content !== undefined) {
        payload.content = await encryptField(payload.content, k)
      }
      // U40: như tên ghi chú — nhãn rỗng gửi dạng rõ làm hàng "nửa mã hóa", mở khóa lại thì hiện toàn ký tự mã hóa.
      if (payload.label === undefined && !isEncryptedEnvelope(prev.label)) payload.label = await encryptField(prev.label, k)
      if (payload.content === undefined && !isEncryptedEnvelope(prev.content)) payload.content = await encryptField(prev.content, k)
    }

    let acctUpd: { key: CryptoKey; kid: string } | null = null
    if (!folder?.is_secure) {
      acctUpd = requireAccountKey()
      if (acctUpd) {
        if (payload.label !== undefined) {
          payload.label = await encryptFieldV2(payload.label, acctUpd.key, acctUpd.kid)
        }
        if (payload.content !== undefined) {
          payload.content = await encryptFieldV2(payload.content, acctUpd.key, acctUpd.kid)
        }
        if (payload.label === undefined && !isEncryptedEnvelope(prev.label)) payload.label = await encryptFieldV2(prev.label, acctUpd.key, acctUpd.kid)
        if (payload.content === undefined && !isEncryptedEnvelope(prev.content)) payload.content = await encryptFieldV2(prev.content, acctUpd.key, acctUpd.kid)
      }
    }

    const holdLocal = (folder?.is_secure ? secure.isUndecided(folderId) : holdWritesLocal()) || awaitingFirstPush(prev)

    try {
      if (holdLocal) throw HOLD_LOCAL
      const data = await noteBodiesService.update(id, payload, {
        row: prev,
        retryOnConflictWithServerState: true,
        beforeOverwrite: async (fresh) => {
          await refuseUnknownKey(folderId, fresh.content)
          if (nextContent !== undefined) await keepOverwritten('note_body', fresh, folderId, nextContent, [base, prev.content], owner)
        },
      })
      const merged: NoteBody = { ...prev, ...data }
      // RAM có thể đã được nạp lại trong lúc chờ (lockNow / loadAll) — tìm lại theo id.
      const at = bodies.value.findIndex((b) => b.id === id)

      if (at === -1) {
        // row đã rời RAM (xóa / nạp lại) — server đã cập nhật, không gán gì thêm
      } else if (folder?.is_secure) {
        const k = secure.getKey(folderId!)
        if (k) {
          bodies.value[at] = {
            ...merged,
            label: await decryptField(data.label, k),
            content: await decryptField(data.content, k),
          }
        } else {
          bodies.value[at] = merged
        }
      } else if (acctUpd) {
        const cur = bodies.value[at]
        // S2C1.6: hết key giữa chừng → RAM chỉ được nhận envelope (payload / row hiện tại).
        bodies.value[at] = keyStillHeld(acctUpd.key)
          ? {
              ...merged,
              label: updates.label ?? prev.label,
              content: updates.content ?? prev.content,
            }
          : {
              ...merged,
              label: payload.label ?? cur.label,
              content: payload.content ?? cur.content,
            }
      } else {
        bodies.value[at] = merged
      }
      isDirty.value = false
      await persistCache()
    } catch (e) {
      if (isSyncConflictError(e) || !sendLater(e)) throw e
      const typed: NoteDraft | null = nextContent === undefined ? null : { kind: 'body', noteId: prev.note_id, bodyId: id, content: nextContent, base: base ?? prev.content, at: startedAt }
      if (e instanceof FolderSealedError && folder?.is_secure && (await waitsForUnlock(folderId!, typed))) return
      const ts = nextLocalUpdatedAt(prev)
      const at = bodies.value.findIndex((b) => b.id === id)
      if (at === -1) return
      const cur = bodies.value[at]
      // U43: thư mục cũng có thể vừa bị khóa trong lúc chờ mạng → giữ bản đã mã hóa, không để bản rõ lại trong RAM rồi mất.
      const folderKeyGone = !!folder?.is_secure && !secure.getKey(folderId!)
      bodies.value[at] =
        folderKeyGone || (acctUpd && !keyStillHeld(acctUpd.key))
          ? {
              ...cur,
              label: payload.label ?? cur.label,
              content: payload.content ?? cur.content,
              updated_at: ts,
            }
          : {
              ...prev,
              label: updates.label ?? prev.label,
              content: updates.content ?? prev.content,
              updated_at: ts,
            }
      const noteIdx = notes.value.findIndex((n) => n.id === prev.note_id)
      if (noteIdx !== -1) {
        notes.value[noteIdx] = { ...notes.value[noteIdx], updated_at: ts }
      }
      isDirty.value = true
      await persistCache()
      learnFolders(e)
      scheduleAutoSync('body-offline')
    }
  }

  /**
   * R2: nhận chữ mà cửa sổ trước chưa kịp lưu — thành bản sửa chưa gửi trên máy này, KHÔNG chờ mạng: mở ghi chú ra là thấy ngay, gõ tiếp trên đúng bản đó,
   * đồng bộ gửi sau. Chưa đăng nhập thì kho máy chính là nơi lưu.
   */
  async function takeText(kind: 'note' | 'note_body', id: string, text: string): Promise<void> {
    if (!useAuthStore().isAuthenticated) return kind === 'note' ? updateNote(id, { title: text }) : updateBody(id, { content: text })
    const rows: (Note | NoteBody)[] = kind === 'note' ? notes.value : bodies.value
    const i = rows.findIndex((r) => r.id === id)
    if (i === -1) return
    rows[i] = { ...rows[i], [kind === 'note' ? 'title' : 'content']: text, updated_at: nextLocalUpdatedAt(rows[i]) }
    isDirty.value = true
    await persistCache()
    scheduleAutoSync('draft')
  }

  async function createBodyForNote(noteId: string, id: string = crypto.randomUUID()): Promise<NoteBody> {
    const secure = useSecureFolderStore()
    const note = notes.value.find((n) => n.id === noteId)
    if (!note) throw new Error('Note not found')
    const folderId = note.folder_id
    const folder = folderFor(folderId)
    const key =
      folderId && folder?.is_secure ? secure.getKey(folderId) : null
    if (folder?.is_secure && !key) {
      throw new Error('Folder locked')
    }
    const list = bodiesForNote(noteId)
    const position = list.length === 0 ? 0 : Math.max(...list.map((b) => b.position)) + 1
    let label = ''
    let content = ''
    if (folder?.is_secure && key) {
      label = await encryptField('', key)
      content = await encryptField('', key)
    }
    const acct = folder?.is_secure ? null : requireAccountKey()
    if (acct) {
      label = await encryptFieldV2('', acct.key, acct.kid)
      content = await encryptFieldV2('', acct.key, acct.kid)
    }
    // Ghi chú chưa lên máy chủ thì phần nội dung mới cũng phải chờ nó (khóa ngoại note_id).
    const holdLocal = (folder?.is_secure ? secure.isUndecided(folderId) : holdWritesLocal()) || awaitingFirstPush(note)
    const started = signOuts
    let row: NoteBody
    let createdOffline = false
    try {
      if (holdLocal) throw HOLD_LOCAL
      row = await noteBodiesService.create(noteId, {
        id,
        label,
        content,
        position,
      })
    } catch (e) {
      if (!sendLater(e) || started !== signOuts) throw e
      const localBody = await localNoteBodiesService.create(noteId, {
        id,
        label,
        content,
        position,
      })
      row = { ...localBody, user_id: '' } as NoteBody
      createdOffline = true
    }
    if (started !== signOuts) return row
    let stored = row
    if (folder?.is_secure && key) {
      stored = {
        ...row,
        label: await decryptField(row.label, key),
        content: await decryptField(row.content, key),
      }
    } else if (acct && keyStillHeld(acct.key)) {
      stored = { ...row, label: '', content: '' }
    }
    bodies.value = withRow(bodies.value, stored)
    // U40: máy chủ chậm, người dùng đã mở ghi chú khác → không đổi phần đang mở sang phần của ghi chú cũ.
    if (activeNoteId.value === noteId && (!acct || keyStillHeld(acct.key))) activeBodyId.value = stored.id
    await persistCache()
    if (createdOffline) scheduleAutoSync('body-create-offline')
    return stored
  }

  async function deleteBody(id: string): Promise<void> {
    const prev = bodies.value.find((b) => b.id === id)
    if (!prev) return
    const sibs = bodiesForNote(prev.note_id)
    if (sibs.length <= 1) {
      await deleteNote(prev.note_id)
      return
    }
    await noteBodiesService.delete(id)
    markRemoved([], [id])
    bodies.value = bodies.value.filter((b) => b.id !== id)
    if (activeBodyId.value === id) {
      const rest = bodiesForNote(prev.note_id)
      activeBodyId.value = rest[0]?.id ?? null
    }
    await persistCache()
  }

  async function deleteNote(
    id: string,
    options: { undoable?: boolean } = {},
  ): Promise<void> {
    const undoable = options.undoable ?? true
    if (undoable) {
      await scheduleDeleteNote(id)
      return
    }
    await deleteNoteImmediately(id)
  }

  async function deleteNoteImmediately(id: string): Promise<void> {
    await notesService.delete(id)
    markRemoved([id], bodies.value.filter((b) => b.note_id === id).map((b) => b.id))
    notes.value = notes.value.filter((n) => n.id !== id)
    bodies.value = bodies.value.filter((b) => b.note_id !== id)
    if (activeNoteId.value === id) activeNoteId.value = null
    if (activeBodyId.value && !bodies.value.some((b) => b.id === activeBodyId.value)) {
      activeBodyId.value = null
    }
    await persistCache()
  }

  async function scheduleDeleteNote(id: string): Promise<void> {
    // U40: xóa ngay sau khi gõ → lưu nốt trước, để Hoàn tác trả lại đủ chữ.
    if (activeNoteId.value === id) await flushEditor()
    const noteIndex = notes.value.findIndex((n) => n.id === id)
    const note = noteIndex === -1 ? null : {
      ...notes.value[noteIndex],
      tags: notes.value[noteIndex].tags.slice(),
    }
    if (!note) return
    const folders = useFoldersStore()
    const folder = note.folder_id
      ? folders.folders.find((f) => f.id === note.folder_id)
      : null
    const noteBodies = bodies.value
      .map((body, index) => ({ body: { ...body }, index }))
      .filter(({ body }) => body.note_id === id)
    const account = useAccountCryptoStore()
    account.markActivity()
    // S2C1.5: Undo / commit-thất-bại có thể chạy SAU khi đã khóa (Khóa ngay / tự khóa trong 5 s)
    // — giữ thêm bản đã seal; lúc khóa RAM (rồi đĩa) chỉ được nhận envelope.
    const accountKey = account.getContentKey()
    const sealedSnap = await sealSecureRowsForCache({
      notes: [note],
      bodies: noteBodies.map(({ body }) => body),
      isSecureFolder: folders.isSecureFolder,
      getKey: useSecureFolderStore().getKey,
      account: accountKey ? { key: accountKey, kid: account.getDekId() } : null,
    })
    // S2C1.6: so theo KEY (không theo isEnabled — logout / mất session làm isEnabled() false).
    const restoringWhileLocked = (): boolean =>
      accountKey !== null && account.getContentKey() !== accountKey
    const snapshotForRestore = (): { n: Note; bs: { body: NoteBody; index: number }[] } => {
      if (!restoringWhileLocked()) return { n: note, bs: noteBodies }
      const sealedBodies = new Map(sealedSnap.bodies.map((b) => [b.id, b]))
      return {
        n: sealedSnap.notes[0] ?? note,
        bs: noteBodies.map(({ body, index }) => ({ body: sealedBodies.get(body.id) ?? body, index })),
      }
    }
    const searchResultIndex = searchResults.value.findIndex((n) => n.id === id)
    const wasInSearchResults = searchResultIndex !== -1
    const prevSearchQuery = searchQuery.value
    const prevActiveNoteId = activeNoteId.value
    const prevActiveBodyId = activeBodyId.value

    markRemoved([id], noteBodies.map(({ body }) => body.id))
    notes.value = notes.value.filter((n) => n.id !== id)
    bodies.value = bodies.value.filter((b) => b.note_id !== id)
    searchResults.value = searchResults.value.filter((n) => n.id !== id)
    if (activeNoteId.value === id) activeNoteId.value = null
    if (activeBodyId.value && !bodies.value.some((b) => b.id === activeBodyId.value)) {
      activeBodyId.value = null
    }
    await persistCache()

    const undoToast = useUndoToastStore()
    const { t } = useLangStore()
    await undoToast.schedule({
      id: `note:${id}`,
      message: t('undo.noteDeleted', {
        title: note.title.trim() || t('notes.untitled'),
        folder: folder?.name ?? t('undo.noFolder'),
      }),
      undo: async () => {
        const { n, bs } = snapshotForRestore()
        restoreNoteSnapshot(n, noteIndex, bs)
        if (wasInSearchResults && searchQuery.value === prevSearchQuery) {
          restoreSearchResultSnapshot(n, searchResultIndex)
        }
        // Đã khóa thì không mở lại ghi chú trong editor (chỉ còn envelope).
        if (!restoringWhileLocked()) {
          if (activeNoteId.value === null && newNote.value === null && prevActiveNoteId === id) {
            activeNoteId.value = prevActiveNoteId
          }
          if (activeBodyId.value === null && newNote.value === null && prevActiveBodyId) {
            activeBodyId.value = prevActiveBodyId
          }
        }
        await persistCache()
      },
      commit: async () => {
        try {
          await notesService.delete(id)
        } catch (e) {
          if (isNetworkError(e)) {
            loadError.value = e instanceof Error ? e.message : 'Delete note failed'
            throw e
          }
          const { n, bs } = snapshotForRestore()
          restoreNoteSnapshot(n, noteIndex, bs)
          if (wasInSearchResults && searchQuery.value === prevSearchQuery) {
            restoreSearchResultSnapshot(n, searchResultIndex)
          }
          if (!restoringWhileLocked()) {
            if (activeNoteId.value === null && newNote.value === null && prevActiveNoteId === id) {
              activeNoteId.value = prevActiveNoteId
            }
            if (activeBodyId.value === null && newNote.value === null && prevActiveBodyId) {
              activeBodyId.value = prevActiveBodyId
            }
          }
          loadError.value = e instanceof Error ? e.message : 'Delete note failed'
          await persistCache()
          return
        }
        if (noteBodies.length > 0) {
          await persistCache()
        }
      },
    })
  }

  function restoreNoteSnapshot(
    note: Note,
    noteIndex: number,
    noteBodies: { body: NoteBody; index: number }[],
  ): void {
    // C16: khôi phục → lần persist sau phải ghi lại row này.
    removedIds.delete(note.id)
    for (const { body } of noteBodies) removedIds.delete(body.id)
    if (!notes.value.some((n) => n.id === note.id)) {
      const nextNotes = notes.value.slice()
      nextNotes.splice(Math.min(Math.max(noteIndex, 0), nextNotes.length), 0, note)
      notes.value = nextNotes
    }

    let nextBodies = bodies.value.slice()
    for (const { body, index } of noteBodies) {
      if (nextBodies.some((b) => b.id === body.id)) continue
      nextBodies.splice(Math.min(Math.max(index, 0), nextBodies.length), 0, body)
    }
    bodies.value = nextBodies
  }

  function restoreSearchResultSnapshot(note: Note, index: number): void {
    if (searchResults.value.some((n) => n.id === note.id)) return
    const next = searchResults.value.slice()
    next.splice(Math.min(Math.max(index, 0), next.length), 0, note)
    searchResults.value = next
  }

  /**
   * Chọn note. `preferredBodyId`: khi chọn body cụ thể (cột BODY).
   */
  function selectNote(
    id: string | null,
    preferredBodyId?: string | null,
  ): void {
    if (id && searchQuery.value.trim()) clearSearch()
    newNote.value = null
    activeNoteId.value = id
    if (!id) {
      activeBodyId.value = null
      return
    }
    const n = notes.value.find((x) => x.id === id)
    if (n?.folder_id) {
      useFoldersStore().alignActiveFolderToNoteFolder(n.folder_id)
    }
    const bs = bodiesForNote(id)
    if (bs.length === 0) {
      activeBodyId.value = null
      return
    }
    if (
      preferredBodyId &&
      bs.some((b) => b.id === preferredBodyId)
    ) {
      activeBodyId.value = preferredBodyId
      return
    }
    const stillValid =
      activeBodyId.value &&
      bs.some((b) => b.id === activeBodyId.value)
    if (!stillValid) {
      activeBodyId.value = bs[0]?.id ?? null
    }
  }

  function selectBody(bodyId: string | null): void {
    activeBodyId.value = bodyId
  }

  function setDirty(value: boolean): void {
    isDirty.value = value
  }

  return {
    notes,
    bodies,
    activeNoteId,
    activeBodyId,
    activeNote,
    activeBody,
    isDirty,
    loadError,
    filterTag,
    searchQuery,
    searchResults,
    searchLoading,
    searchFocusRequest,
    bodiesByNote,
    bodiesForNote,
    notesForFolder,
    runSearch,
    clearSearch,
    requestSearchFocus,
    setFilterTag,
    loadAll,
    forgetRows,
    sessionMark,
    freedDrafts,
    hydrateFromCache,
    newNote,
    startNewNote,
    setEditorFlush,
    flushEditor,
    editorHoldsDraft,
    typedWaiting,
    setAsideTyped,
    releaseTyped,
    keepServerEdits,
    sealerFor,
    plainMayStay,
    keepWholeNote,
    keepOrphans,
    openText,
    keepOverwritten,
    takeText,
    adoptFromDisk,
    createNote,
    createBodyForNote,
    updateNote,
    moveNoteToFolder,
    updateBody,
    deleteNote,
    deleteBody,
    selectNote,
    selectBody,
    setDirty,
    persistCache,
    sealThenReloadExclusive,
  }
})
