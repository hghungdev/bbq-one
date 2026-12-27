import { defineStore } from 'pinia'
import { computed, ref, watch } from 'vue'
import { FOLDERS_CACHE_KEY } from '@/constants/storage'
import { foldersService } from '@/services/folders.service'
import { localFoldersService } from '@/services/localFirst/localNotes.service'
import { useNotesStore } from '@/stores/notes'
import type { Folder } from '@/types'
import { withTimeout } from '@/utils/withTimeout'
import { isOnline } from '@/services/networkReachability.service'
import { isNetworkError } from '@/utils/networkErrors'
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

  async function persistCache(): Promise<void> {
    await safeCacheWrite({ [FOLDERS_CACHE_KEY]: folders.value }, (e) => {
      loadError.value = e instanceof Error ? e.message : 'Cache write failed'
    })
  }

  async function hydrateFromCache(): Promise<void> {
    const cached = await chrome.storage.local.get(FOLDERS_CACHE_KEY)
    const raw = readCachedArray<Folder>(cached[FOLDERS_CACHE_KEY])
    if (raw && raw.length > 0) {
      folders.value = raw
    }
  }

  /** U43: tăng mỗi lần đăng xuất — lượt tải bắt đầu trước đó mà về muộn thì bỏ. */
  let signOuts = 0

  /** QC1: như notes.forgetRows. */
  function forgetRows(): void {
    signOuts++
    folders.value = []
    activeFolderId.value = null
  }

  async function loadAll(signedOut = false): Promise<void> {
    if (signedOut) signOuts++
    const started = signOuts
    loadError.value = null
    try {
      await hydrateFromCache()
      if (!isOnline() && !signedOut) return
      const known = new Set(folders.value.map((f) => f.id))
      const fresh = await withTimeout(
        foldersService.getAll(),
        NETWORK_LOAD_MS,
        'Load folders timed out',
      )
      if (started !== signOuts) return
      // U40: thư mục vừa tạo trong lúc lượt tải còn chạy chưa có trong bản chụp → giữ, không thì ghi chú đang gõ mất chỗ.
      const created = folders.value.filter((f) => !known.has(f.id) && !fresh.some((x) => x.id === f.id))
      folders.value = sortFoldersByUpdatedDesc([...fresh, ...created])
      await persistCache()
    } catch (e) {
      loadError.value = e instanceof Error ? e.message : 'Load folders failed'
      const cached = await chrome.storage.local.get(FOLDERS_CACHE_KEY)
      const raw = readCachedArray<Folder>(cached[FOLDERS_CACHE_KEY])
      if (raw && raw.length > 0) {
        folders.value = raw
      }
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

  /** Note không có folder_id → không coi là secure. */
  function isSecureFolder(folderId: string | null): boolean {
    if (!folderId) return false
    return folders.value.find((f) => f.id === folderId)?.is_secure ?? false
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
    const id = crypto.randomUUID() // gửi hỏng rồi tạo trên máy vẫn là một thư mục (N8)
    try {
      folder = await foldersService.create(trimmed, position, id)
    } catch (e) {
      if (isOnline() && !isNetworkError(e)) throw e
      const local = await localFoldersService.create(trimmed, position, id)
      folder = { ...local, user_id: '' } as Folder
      createdOffline = true
    }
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
    createFolder,
    renameFolder,
    deleteFolder,
    persistCache,
    reorderFoldersByUpdated: (): void => {
      folders.value = sortFoldersByUpdatedDesc(folders.value)
    },
  }
})
