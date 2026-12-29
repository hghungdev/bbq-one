import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { BOOKMARKS_CACHE_KEY } from '@/constants/storage'
import {
  peekBookmarkRestore,
  requestBookmarkRestore,
  takeBookmarkRestoreResult,
  type BookmarkRestoreFailure,
  type BookmarkRestoreResult,
} from '@/services/bookmarkRestore.service'
import { bookmarksService } from '@/services/bookmarks.service'
import { isOnline } from '@/services/networkReachability.service'
import { getCurrentUserId, isAuthenticated } from '@/services/localFirst/authMode'
import { STORE_OWNER_KEYS, storeOpenedFor, storeOwner } from '@/services/localFirst/foreignStash'
import { useAuthStore } from '@/stores/auth'
import { useUndoToastStore } from '@/stores/undoToast'
import { useLangStore } from '@/stores/uiLang'
import type { BookmarkBackup, BookmarkNode } from '@/types/bookmark'
import { isNetworkError } from '@/utils/networkErrors'
import { safeCacheWrite, stripEncryptedBackupTrees } from '@/utils/cacheWrite'
import { buildBookmarkBackupLabel } from '@/utils/bookmarkBackupLabel'
import { countBookmarkUrls } from '@/utils/bookmarkTree'

export const useBookmarksStore = defineStore('bookmarks', () => {
  const liveTree = ref<BookmarkNode[]>([])
  const backups = ref<BookmarkBackup[]>([])
  const selectedBackupId = ref<string | null>(null)
  const working = ref(false)
  /** Service worker đang khôi phục (kể cả lượt bắt đầu từ lần mở trước). */
  const restoring = ref(false)
  const loading = computed(() => working.value || restoring.value)
  const error = ref<string | null>(null)
  /** Dòng báo dưới header: kết quả xóa tất cả / khôi phục, link không mở được. */
  const notice = ref('')
  const lastBackupAt = ref<string | null>(null)
  /** Chuỗi lọc tree (ô 🔍 trên thanh công cụ tab Bookmark). */
  const searchQuery = ref('')
  /** U5: Ctrl+F ở tab Bookmark → InlineSearch mở + focus (tăng để kích watch). */
  const searchFocusRequest = ref(0)

  const selectedBackup = computed(
    () => backups.value.find(b => b.id === selectedBackupId.value) ?? null
  )

  /**
   * QC11: bản sao lưu nào cũng mang tên chủ ('' = lúc chưa đăng nhập) → chỉ nhận của người đang dùng, dù lượt tải về muộn (vừa đăng xuất, đổi người) hay danh sách còn sót trên
   * đĩa. Hỏi phiên như lúc tải; mất mạng thì theo cờ, và tên chủ kho nếu chưa đọc được phiên. `null` = phiên vừa mất mà kho chưa cất xong: hàng trong kho còn là của người đó.
   */
  const ownerOf = (b: BookmarkBackup): string => b.user_id ?? ''
  async function whoNow(): Promise<string | null> {
    if (!(await isAuthenticated())) return storeOpenedFor() === null ? '' : null
    if (isOnline()) return getCurrentUserId().catch(() => '')
    return useAuthStore().user?.id ?? String(storeOwner(await chrome.storage.local.get(STORE_OWNER_KEYS)) ?? '')
  }
  async function mine(rows: BookmarkBackup[]): Promise<BookmarkBackup[]> {
    const who = await whoNow()
    return rows.filter((b) => ownerOf(b) === who)
  }
  /** Bản vừa xóa, sắp hiện lại (Hoàn tác, máy chủ không cho xóa): của lúc chưa đăng nhập thì theo người vừa đăng nhập, như mọi thứ khác (D1). `undefined` = của người đã thoát. */
  async function stillMine(b: BookmarkBackup): Promise<BookmarkBackup | undefined> {
    return (await mine([{ ...b, user_id: ownerOf(b) || ((await whoNow()) ?? '') }]))[0]
  }

  async function hydrateBackupsFromCache(): Promise<boolean> {
    try {
      const cached = await chrome.storage.local.get(BOOKMARKS_CACHE_KEY)
      const raw = cached[BOOKMARKS_CACHE_KEY] as BookmarkBackup[] | undefined
      if (Array.isArray(raw)) {
        backups.value = await mine(raw)
        return backups.value.length > 0
      }
    } catch {
      /* chrome.storage optional in tests */
    }
    return false
  }

  /** N4: như notes.forgetRows — đăng xuất, đổi người thì quên hàng của người trước (trên đĩa: dataOwner.service). `keepFor`: hàng của người này thì giữ. */
  function forgetRows(keepFor?: string): void {
    const me = useAuthStore().user?.id
    backups.value = backups.value.filter((b) => ownerOf(b) === me || ownerOf(b) === keepFor).map((b) => (me && !ownerOf(b) ? { ...b, user_id: me } : b)) // D1: giờ là của người vừa đăng nhập
    if (!selectedBackup.value) selectedBackupId.value = null
  }

  async function persistBackupsCache(): Promise<void> {
    // N8: không cache plaintext tree đã decrypt của backup mã hóa PIN.
    await safeCacheWrite({
      [BOOKMARKS_CACHE_KEY]: stripEncryptedBackupTrees(backups.value),
    })
  }

  /** Gán lỗi thân thiện — không hiện "Failed to fetch" khi offline (banner đã giải thích). */
  function setErrorFromCaught(e: unknown, offlineSilent = false): void {
    if (offlineSilent && (!isOnline() || isNetworkError(e))) {
      error.value = null
      return
    }
    const { t } = useLangStore()
    if (isNetworkError(e)) {
      error.value = t('bookmark.errorOfflineCloud')
      return
    }
    error.value = e instanceof Error ? e.message : String(e)
  }

  /** Load bookmark từ Chrome (live) — không cần mạng. */
  async function loadLive(): Promise<void> {
    working.value = true
    try {
      liveTree.value = await bookmarksService.getFromBrowser()
      error.value = null
    } catch (e) {
      setErrorFromCaught(e)
    } finally {
      working.value = false
    }
  }

  /** Load danh sách backup từ Supabase; offline dùng cache, không báo lỗi mạng thô. */
  async function loadBackups(): Promise<void> {
    working.value = true
    try {
      // Chưa đăng nhập thì danh sách nằm trên máy, không cần mạng.
      if (!isOnline() && (await isAuthenticated())) {
        await hydrateBackupsFromCache()
        return
      }
      const list = await bookmarksService.listBackups()
      // Bản đang chờ hoàn tác vẫn còn trong kho tới khi hết 5 giây — không hiện lại nó.
      const undoing = new Set(useUndoToastStore().items.map((i) => i.id))
      backups.value = (await mine(list)).filter((b) => !undoing.has(`bookmark-backup:${b.id}`))
      await persistBackupsCache()
    } catch (e) {
      if (isNetworkError(e)) {
        await hydrateBackupsFromCache()
        error.value = null
        return
      }
      setErrorFromCaught(e)
    } finally {
      working.value = false
    }
  }

  /** Backup live tree lên Supabase */
  async function backup(label?: string): Promise<void> {
    working.value = true
    error.value = null
    try {
      const tree = await bookmarksService.getFromBrowser()
      const saved = await bookmarksService.saveBackup(tree, label)
      backups.value.unshift(...(await mine([saved])))
      lastBackupAt.value = saved.created_at
      await persistBackupsCache()
    } catch (e) {
      setErrorFromCaught(e)
    } finally {
      working.value = false
    }
  }

  const RESTORE_ERROR = {
    busy: 'bookmark.restoreBusy',
    empty: 'bookmark.restoreEmpty',
    'backup-failed': 'bookmark.restoreBackupFailed',
    failed: 'bookmark.restoreFailed',
    interrupted: 'bookmark.restoreInterrupted',
  } as const satisfies Record<BookmarkRestoreFailure, string>

  /** Nạp lại cây + danh sách (có thêm bản sao lưu an toàn) rồi mới báo — nạp xong là xóa dòng lỗi. */
  async function showRestoreResult(result: BookmarkRestoreResult): Promise<void> {
    const { t } = useLangStore()
    if (result.ok) selectedBackupId.value = null
    await loadLive()
    await loadBackups()
    if (!result.ok) {
      notice.value = ''
      error.value = t(RESTORE_ERROR[result.reason] ?? RESTORE_ERROR.failed)
      return
    }
    notice.value = [
      t('bookmark.restoreDone', { n: result.restored }),
      result.safetyLabel ? t('bookmark.restorePrevious', { label: result.safetyLabel }) : '',
      result.kept > 0 ? t('bookmark.restoreKept') : '',
    ].filter(Boolean).join(' ')
  }

  /** Khôi phục bản được chọn. B3: chạy ở service worker — đóng popup không cắt ngang. */
  async function restore(backupId: string): Promise<void> {
    const bk = backups.value.find(b => b.id === backupId)
    if (!bk || restoring.value) return
    error.value = null
    notice.value = useLangStore().t('bookmark.restoring')
    restoring.value = true
    try {
      await showRestoreResult(await requestBookmarkRestore(bk.tree_json))
    } finally {
      restoring.value = false
    }
  }

  /** B3: mở tab khi lượt khôi phục trước còn chạy / vừa xong / bị ngắt → chờ xong rồi báo. Không có gì → `false`. */
  async function resumeRestore(): Promise<boolean> {
    if (restoring.value) return true
    const state = await peekBookmarkRestore()
    if (!state) return false
    if (state === 'running') notice.value = useLangStore().t('bookmark.restoring')
    restoring.value = true
    try {
      const result = await takeBookmarkRestoreResult()
      if (!result) {
        notice.value = ''
        return false
      }
      await showRestoreResult(result)
      return true
    } finally {
      restoring.value = false
    }
  }

  async function deleteBackup(id: string): Promise<void> {
    const backupIndex = backups.value.findIndex((b) => b.id === id)
    const backup = backupIndex === -1 ? null : {
      ...backups.value[backupIndex],
      tree_json: backups.value[backupIndex].tree_json,
    }
    if (!backup) return
    const prevSelectedBackupId = selectedBackupId.value

    backups.value = backups.value.filter(b => b.id !== id)
    if (selectedBackupId.value === id) selectedBackupId.value = null
    await persistBackupsCache()

    const undoToast = useUndoToastStore()
    const { t } = useLangStore()
    await undoToast.schedule({
      id: `bookmark-backup:${id}`,
      message: t('undo.bookmarkBackupDeleted', { label: backup.label }),
      undo: async () => {
        const back = await stillMine(backup)
        if (!back) return
        restoreBackupSnapshot(back, backupIndex)
        if (selectedBackupId.value === null && prevSelectedBackupId === id) {
          selectedBackupId.value = prevSelectedBackupId
        }
        await persistBackupsCache()
      },
      commit: async () => {
        try {
          await bookmarksService.deleteBackup(id)
        } catch (e) {
          const back = await stillMine(backup)
          if (!back) return
          restoreBackupSnapshot(back, backupIndex)
          if (selectedBackupId.value === null && prevSelectedBackupId === id) {
            selectedBackupId.value = prevSelectedBackupId
          }
          setErrorFromCaught(e)
        }
      },
    })
  }

  function restoreBackupSnapshot(backup: BookmarkBackup, index: number): void {
    if (backups.value.some((b) => b.id === backup.id)) return
    const next = backups.value.slice()
    next.splice(Math.min(Math.max(index, 0), next.length), 0, backup)
    backups.value = next
  }

  function exportHTML(): void {
    bookmarksService.exportAsHTML(liveTree.value)
  }

  function setSearchQuery(q: string): void {
    searchQuery.value = q.trim()
  }

  function clearBookmarkSearch(): void {
    searchQuery.value = ''
  }

  function requestSearchFocus(): void {
    searchFocusRequest.value++
  }

  /**
   * Xóa mọi bookmark trên trình duyệt (folder gốc Chromium giữ nguyên).
   * S11: Chrome không có thùng rác bookmark → LUÔN sao lưu trước; sao lưu lỗi thì không xóa gì (trả null).
   */
  async function deleteAllFromBrowser(): Promise<{ deleted: number; label: string } | null> {
    working.value = true
    error.value = null
    try {
      const tree = await bookmarksService.getFromBrowser()
      const label = buildBookmarkBackupLabel('before-delete')
      let saved: BookmarkBackup
      try {
        saved = await bookmarksService.saveBackup(tree, label)
      } catch {
        error.value = useLangStore().t('bookmark.deleteAllBackupFailed')
        return null
      }
      backups.value.unshift(...(await mine([saved])))
      await persistBackupsCache()
      const deleted = countBookmarkUrls(tree)
      if ((await bookmarksService.deleteAllFromBrowser()) === false) {
        error.value = useLangStore().t('bookmark.restoreBusy')
        return null
      }
      await loadLive()
      return { deleted, label: saved.label ?? label }
    } catch (e) {
      setErrorFromCaught(e)
      return null
    } finally {
      working.value = false
    }
  }

  return {
    liveTree, backups, selectedBackupId, selectedBackup,
    loading, error, notice, lastBackupAt, searchQuery, searchFocusRequest,
    loadLive, loadBackups, forgetRows, backup, restore, resumeRestore, deleteBackup, exportHTML,
    setSearchQuery, clearBookmarkSearch, requestSearchFocus, deleteAllFromBrowser,
  }
})
