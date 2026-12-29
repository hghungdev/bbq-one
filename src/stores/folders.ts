import { defineStore } from 'pinia'
import { computed, ref, watch } from 'vue'
import { FOLDERS_CACHE_KEY } from '@/constants/storage'
import { secureFoldersInUse, UNSENT_KEYS } from '@/services/localFirst/secureFoldersInUse'
import { notesService } from '@/services/notes.service'
import { localStore } from '@/services/localFirst/localStore.service'
import { STORE_OWNER_KEYS, storeOwner } from '@/services/localFirst/foreignStash'
import { settleKeyChanges } from '@/services/localFirst/folderKeyChanges'
import { trackRowsOwner } from '@/services/localFirst/rowsOwner'
import { useAuthStore } from '@/stores/auth'
import { LOCAL_STORAGE_KEYS, type LocalFolder } from '@/types/localFirst'
import { foldersService } from '@/services/folders.service'
import { localFoldersService } from '@/services/localFirst/localNotes.service'
import { useNotesStore } from '@/stores/notes'
import type { Folder } from '@/types'
import { withTimeout } from '@/utils/withTimeout'
import { isOnline } from '@/services/networkReachability.service'
import { isNetworkError, isSessionGoneError } from '@/utils/networkErrors'
import { scheduleAutoSync } from '@/services/autoSync.service'
import { readCachedArray, safeCacheWrite } from '@/utils/cacheWrite'

const NETWORK_LOAD_MS = 12_000

function sortFoldersByUpdatedDesc(list: Folder[]): Folder[] {
  return list.slice().sort((a, b) => {
    const tb = new Date(b.updated_at ?? b.created_at).getTime()
    const ta = new Date(a.updated_at ?? a.created_at).getTime()
    return tb - ta
  })
}

export const useFoldersStore = defineStore('folders', () => {
  const folders = ref<Folder[]>([])
  const activeFolderId = ref<string | null>(null)
  const loadError = ref<string | null>(null)

  const activeFolder = computed(
    () => folders.value.find((f) => f.id === activeFolderId.value) ?? null,
  )

  const rowsOwner = trackRowsOwner()

  async function persistCache(): Promise<void> {
    // T1: kho đã sang tên người khác → không ghi thư mục của người trước xuống đó.
    if (rowsOwner.foreign(storeOwner(await chrome.storage.local.get(STORE_OWNER_KEYS)), useAuthStore().user?.id)) return
    await safeCacheWrite({ [FOLDERS_CACHE_KEY]: folders.value }, (e) => {
      loadError.value = e instanceof Error ? e.message : 'Cache write failed'
    })
  }

  async function hydrateFromCache(): Promise<void> {
    const started = signOuts
    const cached = await chrome.storage.local.get([FOLDERS_CACHE_KEY, ...STORE_OWNER_KEYS])
    if (started !== signOuts) return
    const owner = storeOwner(cached)
    if (rowsOwner.foreign(owner, useAuthStore().user?.id)) return forgetRows()
    rowsOwner.took(owner)
    const raw = readCachedArray<Folder>(cached[FOLDERS_CACHE_KEY])
    if (raw && raw.length > 0) {
      folders.value = raw
    }
  }

  /** U43: tăng mỗi lần đăng xuất — lượt tải bắt đầu trước đó mà về muộn thì bỏ. */
  let signOuts = 0

  /** QC1: như notes.forgetRows. */
  function forgetRows(keepFor?: string): void {
    if (keepFor !== undefined && !rowsOwner.foreign(keepFor)) return
    signOuts++
    folders.value = []
    activeFolderId.value = null
    rowsOwner.forget()
    seenSecure.clear()
    loadError.value = null
  }

  /**
   * T9: thư mục tạo lúc chưa đăng nhập hoặc mất mạng, còn chờ gửi. Máy chủ chưa có nó → không thêm vào thì trong lúc gửi lần đầu, màn hình báo "Chưa có thư mục"
   * và mọi ghi chú biến mất.
   */
  async function waitingToBeSent(): Promise<Folder[]> {
    const { user, isAuthenticated } = useAuthStore()
    if (!isAuthenticated) return []
    const stored = await chrome.storage.local.get([LOCAL_STORAGE_KEYS.folders, ...STORE_OWNER_KEYS])
    if (rowsOwner.foreign(storeOwner(stored), user?.id)) return []
    const rows: unknown = stored[LOCAL_STORAGE_KEYS.folders]
    return (Array.isArray(rows) ? (rows as LocalFolder[]) : []).filter((f) => !f.__synced).map(({ __synced: _s, ...f }) => ({ ...f, user_id: '' }) as Folder)
  }

  /** S3: thư mục bảo mật vừa rời danh sách máy chủ mà ở đây còn chữ chưa gửi trong đó → xếp lại vào kho chờ gửi, thư mục có lại (services/localFirst/secureFoldersInUse). */
  async function secureStillNeeded(fresh: readonly Folder[], started: number): Promise<Folder[]> {
    const { user, isAuthenticated } = useAuthStore()
    const gone = [...seenSecure.values(), ...folders.value.filter((f) => f.is_secure)].filter((f, i, all) => f.user_id && !fresh.some((x) => x.id === f.id) && all.findIndex((x) => x.id === f.id) === i)
    if (!isAuthenticated || !user || gone.length === 0) return []
    const back = secureFoldersInUse(gone, await chrome.storage.local.get(UNSENT_KEYS), user.id)
    const out: Folder[] = []
    for (const f of back) {
      if (started !== signOuts || !(await notesService.isGone('folders', f.id))) continue
      await localStore.pushItem(LOCAL_STORAGE_KEYS.folders, f, { account: user.id })
      out.push({ ...f, user_id: '' } as Folder)
    }
    if (out.length > 0) scheduleAutoSync('secure-folder-back')
    return out
  }

  async function loadAll(signedOut = false): Promise<void> {
    if (signedOut) signOuts++
    const started = signOuts
    loadError.value = null
    try {
      await hydrateFromCache()
      if (!isOnline() && !signedOut) return
      const known = new Set(folders.value.map((f) => f.id))
      const load = (): Promise<Folder[]> => withTimeout(foldersService.getAll(), NETWORK_LOAD_MS, 'Load folders timed out')
      const waitingBefore = await waitingToBeSent()
      let fresh = await load()
      // H8: thư mục vừa rời kho chờ gửi mà danh sách không có nó → danh sách là bản chụp từ trước lúc nó lên tới nơi. Dùng luôn thì thư mục cùng ghi chú của nó biến khỏi màn hình.
      if (waitingBefore.some((f) => !fresh.some((x) => x.id === f.id))) {
        const still = new Set((await waitingToBeSent()).map((f) => f.id))
        if (started === signOuts && waitingBefore.some((f) => !still.has(f.id) && !fresh.some((x) => x.id === f.id))) fresh = await load()
      }
      if (fresh.length === 0 && folders.value.some((f) => f.user_id) && !(await useAuthStore().trustEmpty())) return // H6
      // W1: khóa mới của thư mục vào máy cùng lúc với bản mã mới của các ghi chú chưa gửi.
      const { user } = useAuthStore()
      if (user && started === signOuts) await settleKeyChanges(user.id, fresh.filter((f) => f.is_secure))
      const waiting = [...(await waitingToBeSent()), ...(await secureStillNeeded(fresh, started))]
      if (started !== signOuts) return
      // U40: thư mục vừa tạo trong lúc lượt tải còn chạy chưa có trong bản chụp → giữ, không thì ghi chú đang gõ mất chỗ.
      const onServer = new Set(fresh.map((f) => f.id))
      const created = folders.value.filter((f) => !known.has(f.id) && !onServer.has(f.id))
      const shown = new Set([...onServer, ...created.map((f) => f.id)])
      folders.value = sortFoldersByUpdatedDesc([...fresh, ...created, ...waiting.filter((f) => !shown.has(f.id))])
      await persistCache()
    } catch (e) {
      loadError.value = e instanceof Error ? e.message : 'Load folders failed'
      await hydrateFromCache()
    }
  }

  function selectFolder(id: string | null): void {
    const notesStore = useNotesStore()
    notesStore.clearSearch()
    if (activeFolderId.value === id) return
    activeFolderId.value = id
    notesStore.selectNote(null)
  }

  /** Đổi folder đang chọn mà không xóa note (vd. chọn note từ kết quả search global). */
  function alignActiveFolderToNoteFolder(folderId: string | null): void {
    if (folderId && activeFolderId.value !== folderId) {
      activeFolderId.value = folderId
    }
  }

  /**
   * S3 (QC11): thư mục bảo mật từng thấy trong phiên này. Bị xóa ở máy khác thì nó rời danh sách, nhưng ghi chú của nó đang mở ở đây vẫn là chữ phải niêm phong — coi là thư mục thường
   * thì chữ đọc được xuống đĩa.
   */
  const seenSecure = new Map<string, Folder>()
  watch(() => folders.value.filter((f) => f.is_secure), (list) => { for (const f of list) seenSecure.set(f.id, f) }, { immediate: true, flush: 'sync' })
  const goneSecure = (id: string | null): Folder | undefined => (id && !folders.value.some((f) => f.id === id) ? seenSecure.get(id) : undefined)

  /** Note không có folder_id → không coi là secure. */
  function isSecureFolder(folderId: string | null): boolean {
    if (!folderId) return false
    return (folders.value.find((f) => f.id === folderId) ?? goneSecure(folderId))?.is_secure ?? false
  }

  async function createFolder(name: string): Promise<Folder> {
    useNotesStore().clearSearch()
    const trimmed = name.trim()
    if (!trimmed) {
      throw new Error('Folder name required')
    }
    const position =
      folders.value.length === 0
        ? 0
        : Math.max(...folders.value.map((f) => f.position)) + 1
    let folder: Folder
    let createdOffline = false
    const started = signOuts
    const id = crypto.randomUUID() // gửi hỏng rồi tạo trên máy vẫn là một thư mục (N8)
    try {
      folder = await foldersService.create(trimmed, position, id)
    } catch (e) {
      if ((isOnline() && !isNetworkError(e) && !isSessionGoneError(e)) || started !== signOuts) throw e
      const local = await localFoldersService.create(trimmed, position, id)
      folder = { ...local, user_id: '' } as Folder
      createdOffline = true
    }
    if (started !== signOuts) return folder // T1: đã đăng xuất / đổi người trong lúc chờ
    folders.value = sortFoldersByUpdatedDesc([...folders.value, folder])
    activeFolderId.value = folder.id
    useNotesStore().selectNote(null)
    await persistCache()
    if (createdOffline) scheduleAutoSync('folder-create-offline')
    return folder
  }

  async function renameFolder(id: string, name: string): Promise<void> {
    const trimmed = name.trim()
    if (!trimmed) {
      throw new Error('Folder name required')
    }
    // Folder không có cột synced_at trong DB schema hiện tại → không thể queue
    // rename offline rồi push sau qua dirty-detection. Để tránh data drift, yêu
    // cầu mạng cho rename. createFolder offline vẫn được xử lý qua localFirst.
    const data = await foldersService.update(id, { name: trimmed })
    const idx = folders.value.findIndex((f) => f.id === id)
    if (idx !== -1) folders.value[idx] = data
    folders.value = sortFoldersByUpdatedDesc(folders.value)
    await persistCache()
  }

  /**
   * Xóa folder + toàn bộ notes trong folder + bodies (notesService.delete → CASCADE note_bodies trên DB).
   */
  async function deleteFolder(id: string): Promise<void> {
    const notesStore = useNotesStore()
    const noteIds = notesStore.notes
      .filter((n) => n.folder_id === id)
      .map((n) => n.id)
    for (const noteId of noteIds) {
      await notesStore.deleteNote(noteId, { undoable: false })
    }
    await foldersService.delete(id)
    folders.value = folders.value.filter((f) => f.id !== id)
    notesStore.clearSearch()
    await persistCache()
  }

  watch(
    () => folders.value.map((f) => f.id).join(','),
    () => {
      const list = folders.value
      // Thư mục đang mở không còn (đăng xuất, xóa ở máy khác) → ghi chú của nó cũng không được nằm lại trên màn hình, dù danh sách nào về trước.
      const notesStore = useNotesStore()
      const shown = notesStore.activeNote?.folder_id
      if (shown && shown === activeFolderId.value && !list.some((f) => f.id === shown)) notesStore.selectNote(null)
      if (list.length === 0) {
        activeFolderId.value = null
        return
      }
      if (
        activeFolderId.value !== null &&
        !list.some((f) => f.id === activeFolderId.value)
      ) {
        activeFolderId.value = list[0].id
        return
      }
      if (activeFolderId.value === null) {
        activeFolderId.value = list[0].id
      }
    },
  )

  return {
    folders,
    activeFolderId,
    activeFolder,
    loadError,
    loadAll,
    forgetRows,
    hydrateFromCache,
    selectFolder,
    alignActiveFolderToNoteFolder,
    isSecureFolder,
    goneSecure,
    createFolder,
    renameFolder,
    deleteFolder,
    persistCache,
    reorderFoldersByUpdated: (): void => {
      folders.value = sortFoldersByUpdatedDesc(folders.value)
    },
  }
})
