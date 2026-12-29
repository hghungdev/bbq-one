<script setup lang="ts">
  import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
  import { storeToRefs } from 'pinia'
  import { useRoute, useRouter } from 'vue-router'
  import NoteEditor from '@/components/notes/NoteEditor.vue'
  import NoteList from '@/components/layout/NoteList.vue'
  import SettingsModal from '@/components/layout/SettingsModal.vue'
  import Sidebar from '@/components/layout/Sidebar.vue'
  import BookmarkTab from '@/components/bookmarks/BookmarkTab.vue'
  import CalendarTab from '@/components/calendar/CalendarTab.vue'
  import AesTool from '@/components/tools/AesTool.vue'
  import CalendarAgendaChip from '@/components/calendar/CalendarAgendaChip.vue'
  import CalendarOverdueReminderDialog from '@/components/calendar/CalendarOverdueReminderDialog.vue'
  import ConflictBackupsDialog from '@/components/sync/ConflictBackupsDialog.vue'
  import LoginModal from '@/components/auth/LoginModal.vue'
  import AccountUnlockModal from '@/components/account/AccountUnlockModal.vue'
  import { useColumnResize } from '@/composables/useColumnResize'
  import { useCommitPendingDeletesOnClose } from '@/composables/useCommitPendingDeletesOnClose'
  import { flushOrphanedPendingDeleteCommits, listUnexpiredPendingDeletes } from '@/services/pendingDeleteCommit.service'
  import { useAuthStore } from '@/stores/auth'
  import { useFoldersStore } from '@/stores/folders'
  import { useNotesStore } from '@/stores/notes'
  import { useSecureFolderStore } from '@/stores/secureFolder'
  import { useAccountCryptoStore } from '@/stores/accountCrypto'
  import { useSyncStore } from '@/stores/sync'
  import { useLangStore } from '@/stores/uiLang'
  import { useCalendarEventsStore } from '@/stores/calendarEvents'
  import { useCalendarPrefsStore } from '@/stores/calendarPrefs'
  import { useBookmarksStore } from '@/stores/bookmarks'
  import { maybeAutoBackup } from '@/services/backupFile.service'
  import { BBQ_AUTH_LOGGED_IN_KEY, BBQ_DATA_OWNER_USER_ID_KEY, BBQ_RESTORE_EPOCH_KEY, BBQ_SIGNING_OUT_KEY, BBQ_WELCOME_SEEN_KEY, NOTE_BODIES_CACHE_KEY, NOTES_CACHE_KEY } from '@/constants/storage'
  import { isDialogOpen } from '@/utils/dialogs'
  import { shouldShowWelcome, storedRowCount } from '@/utils/welcome'
  import { LOCAL_STORAGE_KEYS } from '@/types/localFirst'
  import CloudSyncStatusBadge from '@/components/sync/CloudSyncStatusBadge.vue'
  import type { CloudSyncVariant } from '@/components/sync/CloudSyncStatusBadge.vue'
  import SyncStatusBadge from '@/components/sync/SyncStatusBadge.vue'
  import OldRowsNotice from '@/components/sync/OldRowsNotice.vue'
  import ThemeModeToggle from '@/components/ui/ThemeModeToggle.vue'
  import UndoToast from '@/components/ui/UndoToast.vue'
  import { useUndoToastStore } from '@/stores/undoToast'
  import DashboardSkeleton from '@/components/ui/DashboardSkeleton.vue'
  import OfflineBanner from '@/components/ui/OfflineBanner.vue'
  import AppIcon from '@/components/ui/AppIcon.vue'
  import IconButton from '@/components/ui/IconButton.vue'
  import WelcomeCard from '@/components/ui/WelcomeCard.vue'
  import AccountMenu from '@/components/layout/AccountMenu.vue'
  import LangMenu from '@/components/layout/LangMenu.vue'
  import brandLogo from '@/assets/brand/bbqone-logo.png'
  import brandLogo32 from '@/assets/brand/bbqone-logo-32.png'
  import {
    hasPendingSyncWork,
    initAutoSyncOnNetworkRestore,
    isAutoSyncCompleteMessage,
    runBackgroundAutoSync,
    scheduleAutoSync,
  } from '@/services/autoSync.service'
  import { isOnline, onNetworkStatusChange } from '@/services/networkReachability.service'
  import { groupOverdueIncompleteEvents } from '@/services/calendarOverdueReminder.service'
  import {
    BBQ_CONFLICT_BACKUPS_KEY,
    listConflictBackups,
    removeConflictBackup,
    type ConflictBackupEntry,
  } from '@/utils/syncConflict'
  import { isEncryptedEnvelope } from '@/utils/secureCrypto'
  import {
    ACCOUNT_DEK_SESSION_KEY,
    ACCOUNT_STATUS_SESSION_KEY,
    clearAccountSession,
  } from '@/utils/accountSession'
  import { restoreNoteDrafts, type NotesLoaded } from '@/composables/restoreNoteDrafts'
  import { onAccountLeft } from '@/composables/onAccountLeft'
  import { leaveAccount, settleDataOwner } from '@/composables/settleDataOwner'
  import { storeOpenedFor } from '@/services/localFirst/foreignStash'
  import { authService } from '@/services/auth.service'
  import { readNoteDrafts, setDraftAccount } from '@/services/noteDraft.service'
  import RetroConfirm from '@/components/ui/RetroConfirm.vue'
  import SecureFolderModal from '@/components/folders/SecureFolderModal.vue'

  useCommitPendingDeletesOnClose()

  const auth = useAuthStore()
  const { isAuthenticated } = storeToRefs(auth)
  const folders = useFoldersStore()
  const notes = useNotesStore()
  const secure = useSecureFolderStore()
  const account = useAccountCryptoStore()
  const sync = useSyncStore()
  const langStore = useLangStore()
  const { t } = langStore
  const calendarEvents = useCalendarEventsStore()
  const calendarPrefs = useCalendarPrefsStore()
  const bookmarks = useBookmarksStore()
  const dataReady = ref(false)
  const networkOnline = ref(isOnline())
  const showSettings = ref(false)
  /** B1: Cài đặt mở từ route `?restore=1` (chọn file trong tab) / `?restore=done` (vừa khôi phục). */
  const backupFocus = ref<'restore' | 'done' | null>(null)
  const activeTab = ref<'notes' | 'bookmarks' | 'calendar' | 'crypto'>('calendar')
  /** P20: mục vừa bấm bằng chuột — tooltip ẩn tới khi chuột rê vào lại. */
  const railTipOff = ref<string | null>(null)
  /** U16 / U20 / U28 / A1: 4 mục chính — trên thanh dọc bên trái, chỉ icon (tên ở tooltip). */
  const HEADER_TABS = [
    { id: 'calendar', label: 'app.tabs.calendar', icon: 'calendar' },
    { id: 'notes', label: 'app.tabs.notes', icon: 'notes' },
    { id: 'bookmarks', label: 'app.tabs.bookmark', icon: 'bookmark' },
    { id: 'crypto', label: 'app.tabs.crypto', icon: 'lock' },
  ] as const
  const tabsRef = ref<HTMLElement | null>(null)

  /** Mẫu tablist dọc: ↑ ↓ (và ← →) / Home / End chuyển mục + dời focus (roving tabindex). */
  function onTabsKeydown(e: KeyboardEvent): void {
    const n = HEADER_TABS.length
    const i = HEADER_TABS.findIndex((tab) => tab.id === activeTab.value)
    let next: number
    if (e.key === 'ArrowDown' || e.key === 'ArrowRight') next = (i + 1) % n
    else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') next = (i - 1 + n) % n
    else if (e.key === 'Home') next = 0
    else if (e.key === 'End') next = n - 1
    else return
    e.preventDefault()
    activeTab.value = HEADER_TABS[next].id
    void nextTick(() => tabsRef.value?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus())
  }

  const renamingFolderId = ref<string | null>(null)
  const renamingNoteId = ref<string | null>(null)

  const { colW2, onResizeStart } = useColumnResize()

  const showLoginModal = ref(false)
  /** S2: phiên chờ mã 2 bước (mở lại popup giữa chừng / 2FA vừa bật ở máy khác) → hộp đăng nhập ở bước nhập mã. */
  watch(
    () => auth.mfaPending,
    (pending) => {
      if (pending) showLoginModal.value = true
    },
    { immediate: true },
  )
  const showOverdueReminder = ref(false)
  const conflictBackups = ref<ConflictBackupEntry[]>([])
  const showConflictBackups = ref(false)

  /**
   * H5: người dùng vừa đổi hoặc vừa ra → đóng mọi hộp và dựng lại các tab (đổi `:key`): chữ đang gõ dở trong form, ô tìm, mật khẩu, link lịch riêng trong Cài đặt đều đi theo.
   * Khung soạn ghi chú không dựng lại: nó còn việc phải làm nốt cho người vừa ra (nháp, lượt tạo đang treo) và tự dọn chữ của mình.
   */
  const screens = ref(0)
  onAccountLeft(() => {
    screens.value++
    notesLoaded = 'no'
    conflictBackups.value = []
    showConflictBackups.value = showSettings.value = showOverdueReminder.value = signOutLosesText.value = account.unlockModalOpen = false
    backupFocus.value = formerFolderId.value = renamingFolderId.value = renamingNoteId.value = null
    calendarEvents.closeModal()
    calendarEvents.clearCalendarSearch()
    bookmarks.clearBookmarkSearch()
    bookmarks.forgetRows() // N4: danh sách bản sao lưu trên mây chỉ là bản tải về — không có gì phải chờ
  })

  let stopAutoSyncListener: (() => void) | null = null
  let accountStatusTimer: ReturnType<typeof setInterval> | null = null
  let stopNetworkListener: (() => void) | null = null

  /** S2C1.5: trạng thái mã hóa cũ hơn mức này → hỏi lại server khi refresh. */
  const ACCOUNT_STATUS_MAX_AGE_MS = 5 * 60_000

  let notesLoaded: NotesLoaded = 'no'
  function restoreDraftsOffline(): Promise<void> {
    if (notesLoaded === 'no') notesLoaded = 'failed'
    return maybeRestoreNoteDraft()
  }

  /** Ghi chú về tới nơi là áp nháp ngay (R2: ghi chú vừa tạo không hiện trống trong lúc chờ lịch / thư mục). */
  async function loadStores(): Promise<void> {
    await ownerSettled()
    const mine = screens.value
    const loadNotes = async (): Promise<boolean> => {
      // M4: vừa đổi tài khoản thì lượt đầu bị bỏ giữa chừng (không lỗi, nhưng cũng chưa có gì) → tải lại.
      const ok = (await notes.loadAll()) || (isOnline() && !notes.loadError && (await notes.loadAll()))
      await maybeRestoreNoteDraft()
      return ok
    }
    const [, complete] = await Promise.all([folders.loadAll(), loadNotes(), calendarEvents.loadAll()])
    if (mine !== screens.value) return // người đó vừa ra trong lúc đang tải
    // Chỉ khi chắc chắn đủ danh sách thì "không thấy ghi chú" mới có nghĩa là nó đã bị xóa.
    notesLoaded = complete ? 'yes' : 'failed'
    if (complete && !folders.loadError) await notes.keepOrphans()
    retryLoadLater(complete && !folders.loadError && !calendarEvents.loadError)
  }

  /** V4: tải hỏng dù đang có mạng (máy chủ treo / trục trặc) → tự tải lại, thưa dần, không bắt người dùng đóng mở lại mới thấy ghi chú của mình. */
  const RETRY_LOAD_MS = 5_000
  const RETRY_LOAD_MAX_MS = 60_000
  let retryLoadMs = RETRY_LOAD_MS
  let retryLoadTimer: ReturnType<typeof setTimeout> | null = null
  function retryLoadLater(loaded: boolean): void {
    if (loaded) retryLoadMs = RETRY_LOAD_MS
    if (retryLoadTimer !== null) clearTimeout(retryLoadTimer)
    retryLoadTimer = null
    if (loaded || !isOnline() || !isAuthenticated.value) return
    retryLoadTimer = setTimeout(() => {
      retryLoadTimer = null
      if (isAuthenticated.value) void refreshStoresFromNetwork()
    }, retryLoadMs)
    retryLoadMs = Math.min(retryLoadMs * 2, RETRY_LOAD_MAX_MS)
  }

  /** Tải lại cả ba kho rồi áp nốt nháp còn chờ. */
  async function reloadStores(): Promise<void> {
    await loadStores()
    await maybeRestoreNoteDraft()
  }

  const signedInId = async (): Promise<string | null> => auth.user?.id ?? (await authService.storedUserId())

  /** T1: kho trên máy còn của người trước thì dọn xong đã, rồi mới đọc kho / áp nháp / tải / gửi. Hỏng thì các store tự chặn hàng của người khác. */
  async function ownerSettled(): Promise<void> {
    if (!isAuthenticated.value) return
    try {
      const id = await signedInId()
      if (id) await settleDataOwner(id)
    } catch (e) {
      console.error('[BBQOne] Data owner check failed:', e)
    }
  }

  /**
   * Nháp ghi kèm tài khoản. Mở lúc mất mạng mà không đọc được phiên → lấy chủ dữ liệu ghi trên máy.
   * QC11: phiên vừa hết mà kho ở cửa sổ này chưa cất xong → chữ đang lưu nốt vẫn là của người đó. Ghi thành "không chủ" thì người vào sau nhận nhầm, không thấy thư mục đâu, rồi xóa.
   */
  async function noteDraftAccount(): Promise<void> {
    if (!isAuthenticated.value) return setDraftAccount(storeOpenedFor() ?? '')
    const known = await signedInId()
    setDraftAccount(known ?? String((await chrome.storage.local.get(BBQ_DATA_OWNER_USER_ID_KEY))[BBQ_DATA_OWNER_USER_ID_KEY] ?? ''))
  }
  watch(() => auth.user?.id, () => void noteDraftAccount())

  async function refreshStoresFromNetwork(): Promise<void> {
    await ownerSettled()
    if (!isOnline()) return restoreDraftsOffline()
    // Mount lúc offline thì chưa biết account có mã hóa không (hoặc chỉ biết qua bản session), hoặc
    // trạng thái đã cũ (bật mã hóa ở máy khác) — hỏi lại server trước khi push.
    const statusOld = account.statusAgeMs() > ACCOUNT_STATUS_MAX_AGE_MS
    if (!account.fetched || account.stale || statusOld) await refreshAccountCryptoStatus(false)
    // Chốt delete còn treo (offline-delete đã hết undo window) trước khi pull — tránh row hiện lại tạm thời.
    await flushOrphanedPendingDeleteCommits('respect-expiry')
    // Push dirty rows + entry local-first LÊN cloud trước, rồi mới pull — tránh pull đè offline edits.
    await runBackgroundAutoSync('pre-pull')
    await loadStores()
    // Row có entry pending-delete chưa hết hạn: server chưa xóa nên pull mang nó về lại —
    // ẩn khỏi state để không "hồi sinh" trong UI (context sở hữu undo window tự quyết số phận nó).
    await suppressUnexpiredPendingDeletes()
    // QC1: ghi chú chưa tạo xong ở lần mở trước → giờ biết máy chủ đã có nó chưa.
    await maybeRestoreNoteDraft()
  }

  async function suppressUnexpiredPendingDeletes(): Promise<void> {
    const pending = await listUnexpiredPendingDeletes()
    if (pending.length === 0) return
    const noteIds = new Set(pending.filter((p) => p.kind === 'note').map((p) => p.entityId))
    const calendarIds = new Set(
      pending.filter((p) => p.kind === 'calendar').map((p) => p.entityId),
    )
    if (noteIds.size > 0) {
      notes.notes = notes.notes.filter((n) => !noteIds.has(n.id))
      notes.bodies = notes.bodies.filter((b) => !noteIds.has(b.note_id))
    }
    if (calendarIds.size > 0) {
      calendarEvents.events = calendarEvents.events.filter((e) => !calendarIds.has(e.id))
    }
    if (noteIds.size > 0 || calendarIds.size > 0) {
      // N3.1: loadAll vừa persist row sắp-xóa xuống đĩa — ghi lại cache KHÔNG chứa nó,
      // để context mới hydrate không hồi sinh note đang chờ undo. An toàn với N5 merge:
      // row đĩa SẠCH vắng trong snapshot → drop; Undo ở context sở hữu sẽ persist lại row.
      await Promise.all([notes.persistCache(), calendarEvents.persistCache()])
    }
  }

  function onAutoSyncMessage(
    msg: unknown,
    _sender: chrome.runtime.MessageSender,
    _sendResponse: (response?: unknown) => void,
  ): void {
    if (!isAutoSyncCompleteMessage(msg)) return
    void refreshStoresFromNetwork().then(() => {
      if (sync.status !== 'syncing') {
        sync.markSynced()
      }
    })
  }

  const noteEditorRef = ref<InstanceType<typeof NoteEditor> | null>(null)

  const loadErrorLine = computed(() => {
    // Y2: thư mục phải khóa vì bị đổi ở nơi khác mà ở đây còn chữ đang gõ.
    const waiting = folders.folders.find((f) => notes.typedWaiting.has(f.id))
    if (waiting) return t('notes.typedWaits', { folder: waiting.name })
    const raw = (notes.loadError || folders.loadError)?.trim()
    if (!raw) return ''
    if (/failed to fetch|networkerror|network request failed/i.test(raw)) {
      return t('app.errorConnect')
    }
    return `${t('common.error')} ${raw}`
  })

  function isTypingInEditorOrInput(t: EventTarget | null): boolean {
    if (!t || !(t instanceof HTMLElement)) return false
    const tag = t.tagName
    if (tag === 'INPUT' || tag === 'TEXTAREA') return true
    if (t.isContentEditable) return true
    if (t.closest('.ProseMirror') || t.closest('.note-editor__prose')) return true
    return false
  }

  function onGlobalKeydown(e: KeyboardEvent): void {
    if (e.key === 'F2') {
      // U40: thư mục trống mở sẵn dòng tên — chưa gõ gì thì F2 vẫn là đổi tên thư mục.
      const blankTitle = notes.newNote !== null && e.target instanceof HTMLInputElement && e.target.matches('.note-editor__title') && e.target.value === ''
      if (!blankTitle && isTypingInEditorOrInput(e.target)) return
      e.preventDefault()
      // U42: vừa bấm vào thư mục (ghi chú đầu tự mở) → F2 vẫn là đổi tên thư mục.
      const onFolder = e.target instanceof HTMLElement && e.target.closest('.folder-item') !== null
      if (notes.activeNoteId && !onFolder) {
        renamingNoteId.value = notes.activeNoteId
        renamingFolderId.value = null
        return
      }
      if (folders.activeFolderId) {
        renamingFolderId.value = folders.activeFolderId
        renamingNoteId.value = null
      }
      return
    }
    if (e.ctrlKey && e.key.toLowerCase() === 'f') {
      e.preventDefault()
      // U5: mỗi tab có ô 🔍 riêng trong thanh công cụ của nó.
      if (activeTab.value === 'calendar') calendarEvents.requestSearchFocus()
      else if (activeTab.value === 'bookmarks') bookmarks.requestSearchFocus()
      else if (activeTab.value === 'notes') notes.requestSearchFocus()
    }
    if (e.ctrlKey && e.key.toLowerCase() === 'n') {
      e.preventDefault()
      // U40: chỉ ở tab Ghi chú, nơi thấy được dòng tên (trước đây ở tab Lịch / Bookmark tạo ghi chú rỗng mà không báo).
      if (activeTab.value !== 'notes' || isSearchActive.value || isDialogOpen()) return
      const fid = folders.activeFolderId
      if (!fid || secure.isFolderLocked(fid)) return
      notes.startNewNote(fid)
    }
    if (e.ctrlKey && e.key.toLowerCase() === 's') {
      e.preventDefault()
      void noteEditorRef.value?.flushSave()
    }
  }

  const route = useRoute()
  const router = useRouter()

  /**
   * F1: thanh địa chỉ (`bbq …`) mở popup với `?note=` (Enter trên một gợi ý → mở đúng ghi chú) hoặc `?q=` (dòng mặc
   * định → ô tìm ghi chú điền sẵn). Áp một lần rồi xóa query (mở lại popup không áp lại).
   */
  function applyOmniboxRoute(): void {
    // B1: "Khôi phục từ file…" trong popup mở tab tới đây; khôi phục xong trang tải lại với `restore=done`.
    const restore = route.query.restore
    if (restore === '1' || restore === 'done') {
      backupFocus.value = restore === '1' ? 'restore' : 'done'
      showSettings.value = true
      void router.replace({ path: '/dashboard' })
      return
    }
    const noteId = typeof route.query.note === 'string' ? route.query.note : ''
    // F4: gợi ý của một section → mở đúng tab section đó (không còn → section đầu, như F1).
    const sectionId = typeof route.query.section === 'string' ? route.query.section : null
    const q = typeof route.query.q === 'string' ? route.query.q.trim() : ''
    if (!noteId && !q) return
    if (noteId && notes.notes.some((n) => n.id === noteId)) {
      activeTab.value = 'notes'
      notes.selectNote(noteId, sectionId)
    } else if (q) {
      activeTab.value = 'notes'
      void notes.runSearch(q)
    }
    void router.replace({ path: '/dashboard' })
  }

  const showWelcome = ref(false)

  /** X2: màn chào một lần — người đã có dữ liệu / đã đăng nhập (cập nhật từ bản cũ) không thấy, chỉ ghi "đã xem". */
  async function maybeShowWelcome(): Promise<void> {
    const r = await chrome.storage.local.get(BBQ_WELCOME_SEEN_KEY)
    if (r[BBQ_WELCOME_SEEN_KEY] === true) return
    // Y1 (B-1): cache có thể rỗng trong khi kho máy đã có dữ liệu (kho nạp sau) → đếm thẳng trong kho.
    const local = await chrome.storage.local.get([
      LOCAL_STORAGE_KEYS.folders,
      LOCAL_STORAGE_KEYS.notes,
      LOCAL_STORAGE_KEYS.calendarEvents,
    ])
    if (
      shouldShowWelcome({
        seen: false,
        signedIn: !isAnonymous.value,
        folderCount: folders.folders.length + storedRowCount(local[LOCAL_STORAGE_KEYS.folders]),
        noteCount: notes.notes.length + storedRowCount(local[LOCAL_STORAGE_KEYS.notes]),
        eventCount: calendarEvents.events.length + storedRowCount(local[LOCAL_STORAGE_KEYS.calendarEvents]),
      })
    ) {
      showWelcome.value = true
    }
    // A3: ghi ngay khi đã quyết — popup đóng bằng cách bấm ra ngoài không làm màn chào hiện lại mãi.
    await chrome.storage.local.set({ [BBQ_WELCOME_SEEN_KEY]: true })
  }

  async function onWelcomeClose(): Promise<void> {
    showWelcome.value = false
    await chrome.storage.local.set({ [BBQ_WELCOME_SEEN_KEY]: true })
  }

  onMounted(async () => {
    window.addEventListener('keydown', onGlobalKeydown, true)
    await langStore.loadLang()
    // L1: đọc công tắc ngày âm trước khi vẽ lịch (không ném lỗi).
    await calendarPrefs.init()
    // Chốt xóa ĐÃ HẾT HẠN trước khi pull; entry chưa hết hạn có thể thuộc undo window
    // đang sống ở dashboard-tab khác — không được force (N4).
    await flushOrphanedPendingDeleteCommits('respect-expiry')
    await noteDraftAccount()
    await ownerSettled()
    // A2: phiên mất lúc app đang đóng → kho còn là của người đó, cất đi rồi mới hiện. Cờ còn bật = mạng chập chờn nên chưa đọc được phiên, chưa phải đã đăng xuất.
    const stillFlagged = (await chrome.storage.local.get(BBQ_AUTH_LOGGED_IN_KEY))[BBQ_AUTH_LOGGED_IN_KEY] === true
    if (!isAuthenticated.value && !stillFlagged) await leaveAccount().catch((e: unknown) => console.error('[BBQOne] Put-away failed:', e))
    // Hiện UI ngay từ cache; refresh network chạy nền (tránh treo popup khi Supabase chậm).
    await Promise.all([
      folders.hydrateFromCache(),
      notes.hydrateFromCache(),
      calendarEvents.hydrateFromCache(),
    ])
    // R2: chữ lần mở trước chưa kịp gửi → hiện ngay, trước khi người dùng kịp gõ tiếp vào bản cũ.
    await maybeRestoreNoteDraft(false) // gửi đi ở lượt đồng bộ ngay dưới (refreshStoresFromNetwork)
    // D6: lần trước bấm Đăng xuất rồi app bị đóng khi chưa xong → làm nốt. Chữ chưa gửi giờ đã vào kho, đăng xuất là được cất.
    if (isAuthenticated.value && (await wasSigningOut())) await onLogout().catch((e: unknown) => console.error('[BBQOne] Sign-out not finished:', e))
    dataReady.value = true
    // X2: mở để làm việc khác (gợi ý thanh địa chỉ, khôi phục, nhập mã 2 bước) → lần này không chắn bằng màn chào.
    // Đọc route TRƯỚC applyOmniboxRoute (hàm đó xóa query).
    const openedPlain = Object.keys(route.query).length === 0 && !auth.mfaPending
    applyOmniboxRoute()
    if (openedPlain) void maybeShowWelcome()
    // B1: tự sao lưu khi mở (kiểu Termius) — sau khi vẽ xong, không chặn lúc mở; service tự bỏ qua khi đã đăng nhập,
    // công tắc tắt, hôm nay đã kiểm hoặc dữ liệu không đổi.
    window.setTimeout(() => {
      void maybeAutoBackup({ signedIn: !isAnonymous.value, now: new Date() }).catch((e) => console.error(e))
    }, 1500)
    chrome.storage.onChanged.addListener(onRestoreEpochChanged)
    chrome.storage.onChanged.addListener(onAccountSessionChanged)
    chrome.storage.onChanged.addListener(onSignedOutElsewhere)
    chrome.storage.onChanged.addListener(onNotesSavedElsewhere)
    // Không có ai đăng nhập → không được còn trạng thái/DEK account trong session.
    if (auth.initialized && !isAuthenticated.value) await clearAccountSession()
    await refreshAccountCryptoStatus()
    // S2C1.5: nháp còn chờ (bản mã, ghi chú chưa tạo xong) → thử lại khi đã biết account có mã hóa không. Còn khóa → giữ nguyên, áp sau khi mở khóa.
    await maybeRestoreNoteDraft()
    // S2C1.6: popup/tab mở lâu — hỏi lại trạng thái mã hóa định kỳ (bật ở máy khác; lần kiểm tra
    // trước lỗi → ghi đang giữ ở máy sẽ được đẩy khi biết trạng thái).
    accountStatusTimer = setInterval(() => {
      if (isOnline() && isAuthenticated.value && account.statusAgeMs() > ACCOUNT_STATUS_MAX_AGE_MS) {
        void refreshAccountCryptoStatus(false)
      }
    }, 60_000)
    void refreshStoresFromNetwork().then(() => {
      void maybeShowConflictBackups()
    })
    stopAutoSyncListener = initAutoSyncOnNetworkRestore()
    stopNetworkListener = onNetworkStatusChange((online) => {
      networkOnline.value = online
      if (online) void refreshStoresFromNetwork()
    })
    chrome.runtime.onMessage.addListener(onAutoSyncMessage)
  })

  /** B1: trang khác vừa khôi phục từ file → tải lại; RAM cũ không được ghi đè dữ liệu mới (N5). */
  function onRestoreEpochChanged(changes: Record<string, chrome.storage.StorageChange>, area: string): void {
    if (area === 'local' && changes[BBQ_RESTORE_EPOCH_KEY]) location.reload()
  }

  onUnmounted(() => {
    window.removeEventListener('keydown', onGlobalKeydown, true)
    chrome.storage.onChanged.removeListener(onRestoreEpochChanged)
    stopAutoSyncListener?.()
    stopNetworkListener?.()
    chrome.runtime.onMessage.removeListener(onAutoSyncMessage)
    chrome.storage.onChanged.removeListener(onAccountSessionChanged)
    chrome.storage.onChanged.removeListener(onSignedOutElsewhere)
    chrome.storage.onChanged.removeListener(onNotesSavedElsewhere)
    if (accountStatusTimer) clearInterval(accountStatusTimer)
    if (retryLoadTimer !== null) clearTimeout(retryLoadTimer)
  })

  watch(isAuthenticated, (authed) => {
    void noteDraftAccount()
    if (authed) {
      notesLoaded = 'no' // danh sách đang có là của lúc chưa đăng nhập
      void maybeShowConflictBackups()
      // Login qua LoginModal không remount trang — phải tự nạp trạng thái mã hóa của account mới.
      void refreshAccountCryptoStatus()
    } else {
      // Session mất ngoài onLogout (token thu hồi, logout ở máy khác / context khác).
      // S2C1.5: khóa ĐÚNG quy trình (seal + nạp lại RAM) TRƯỚC khi quên trạng thái — còn key thì
      // flush editor / persist đều mã hóa. S2C1.6: chỉ quên khi chưa ai đăng nhập lại (clearStatus
      // muộn không được xóa trạng thái của phiên mới); lockAccountNow không bao giờ ném.
      void (async () => {
        await lockAccountNow({ clearSession: false })
        if (isAuthenticated.value) return
        secure.lockAll()
        account.clearStatus()
        // U43: như onLogout — cửa sổ này cũng không được giữ ghi chú của tài khoản vừa thoát.
        await showSignedOut()
      })()
    }
  })

  /**
   * S2C1: trạng thái encrypted-account phải khớp session hiện tại. Lỗi mạng KHÔNG được làm
   * sập phần còn lại của onMounted — để fetched=false, refreshStoresFromNetwork thử lại.
   * S2C1.7: `promptUnlock=false` (hỏi lại định kỳ / sau auto-sync) chỉ nhắc mở khóa khi lần này
   * mới biết account bật mã hóa — không mở lại modal user đã đóng.
   */
  async function refreshAccountCryptoStatus(promptUnlock = true): Promise<void> {
    if (!isAuthenticated.value) return
    const knewEnabled = account.isEnabled()
    try {
      await account.refreshStatus()
    } catch (e) {
      console.warn('[BBQOne] Account encryption status check failed:', e)
      return
    }
    // S2C1.4/1.6: lúc trạng thái còn chưa biết, ghi được giữ lại ở máy (local-first + dirty row) —
    // giờ biết rồi thì đẩy (có key → v2; khóa → vẫn giữ).
    if (await hasPendingSyncWork()) scheduleAutoSync('account-status')
    // Draft bị bỏ qua lúc chưa biết trạng thái — giờ áp được nếu không cần mở khóa.
    if (!account.isEnabled()) void maybeRestoreNoteDraft()
    if (!account.isEnabled() || account.isUnlocked()) return
    // S2C1.3: mở lại popup trong phiên → DEK còn trong chrome.storage.session, không hỏi lại.
    if (await account.restoreFromSession()) {
      await account.decryptLoadedAccountRows()
      scheduleAutoSync('account-unlocked')
      void maybeRestoreNoteDraft()
      return
    }
    if (promptUnlock || !knewEnabled) account.unlockModalOpen = true
  }

  /**
   * S2C1.3: popup và tab dùng chung DEK trong chrome.storage.session — một nơi khóa (hoặc hết
   * hạn tự khóa) thì mọi nơi khóa; một nơi mở khóa thì nơi khác mở theo.
   */
  function onAccountSessionChanged(
    changes: Record<string, chrome.storage.StorageChange>,
    area: string,
  ): void {
    if (area !== 'session') return
    // S2C1.5: bật / tắt mã hóa ở context khác (popup ↔ tab) → hỏi lại ngay, đừng đợi tới lần
    // refresh sau mà đẩy plaintext. Chỉ phản ứng khi khác trạng thái đang giữ (không lặp vòng).
    if (ACCOUNT_STATUS_SESSION_KEY in changes) {
      const next = changes[ACCOUNT_STATUS_SESSION_KEY].newValue as { row?: unknown } | undefined
      if (next && !!next.row !== account.isEnabled()) void refreshAccountCryptoStatus()
    }
    if (!(ACCOUNT_DEK_SESSION_KEY in changes)) return
    const removed = changes[ACCOUNT_DEK_SESSION_KEY].newValue === undefined
    if (removed) {
      if (account.isUnlocked()) void lockAccountNow({ clearSession: false })
      return
    }
    if (!account.isEnabled() || account.isUnlocked()) return
    void account.restoreFromSession().then(async (ok) => {
      if (!ok) return
      account.unlockModalOpen = false
      await onAccountUnlocked()
    })
  }

  function onSignedOutElsewhere(changes: Record<string, chrome.storage.StorageChange>, area: string): void {
    if (area === 'local' && changes[BBQ_AUTH_LOGGED_IN_KEY]?.newValue === false) void auth.followSignOut()
  }

  function onNotesSavedElsewhere(changes: Record<string, chrome.storage.StorageChange>, area: string): void {
    if (area !== 'local') return
    // Q3: cửa sổ khác vừa lưu → ghi chú đang mở ở đây theo kịp, không gõ tiếp trên bản cũ. (Chính cửa sổ này vừa ghi thì giờ sửa đã khớp.)
    if (changes[NOTES_CACHE_KEY] || changes[NOTE_BODIES_CACHE_KEY]) {
      void notes.adoptFromDisk({ notes: changes[NOTES_CACHE_KEY]?.newValue, bodies: changes[NOTE_BODIES_CACHE_KEY]?.newValue })
    }
    // N2: bản sửa của máy này vừa thua bản máy khác → chữ trên màn hình sắp đổi, nói ngay chứ không đợi lần mở sau.
    const { newValue, oldValue } = changes[BBQ_CONFLICT_BACKUPS_KEY] ?? {}
    const known = new Set((Array.isArray(oldValue) ? (oldValue as ConflictBackupEntry[]) : []).map((e) => e.id))
    if (Array.isArray(newValue) && (newValue as ConflictBackupEntry[]).some((e) => e.lost === 'mine' && !known.has(e.id))) void maybeShowConflictBackups()
  }

  /** "Khóa ngay" / hết hạn: lưu edit đang chờ (còn key) → đóng ghi chú → khóa. */
  async function lockAccountNow(opts: { clearSession?: boolean } = {}): Promise<void> {
    try {
      // U40: chờ tối đa 3 giây — lượt lưu treo không được chặn việc khóa.
      await notes.flushEditor(3_000)
    } catch {
      /* draft vẫn nằm trong chrome.storage.session (C8.1) */
    }
    notes.selectNote(null)
    // S2C1.6: không bao giờ ném — logout / mất session phải đi tiếp dù khóa gặp lỗi (lockNow vẫn
    // bỏ key trong `finally`).
    try {
      await account.lockNow(opts)
    } catch (e) {
      console.error('[BBQOne] Account lock failed:', e)
    }
    // S2C1.5: lockNow nạp lại RAM từ đĩa — secure folder đang mở phải overlay lại (v1 key riêng).
    try {
      await secure.decryptLoadedSecureRows()
    } catch (e) {
      console.warn('[BBQOne] Secure folder re-open after lock failed:', e)
    }
  }

  /** U26: logo đúng cỡ từng mật độ màn hình — 1x không để trình duyệt tự thu 64 → 32 px (nhòe). */
  const brandLogoSrcset = `${brandLogo32} 1x, ${brandLogo} 2x`

  /** Anonymous: chưa đăng nhập */
  const isAnonymous = computed(() => !isAuthenticated.value)
  /** U22: email cho avatar / menu tài khoản — null khi phiên offline "mềm" chưa có user. */
  const accountEmail = computed(() => auth.user?.email ?? null)

  /** QC1: đăng xuất xóa cả nháp → chữ nào không lưu được thì hỏi trước. */
  const signOutLosesText = ref(false)

  /** D6: nhớ là đang đăng xuất, tới khi xong hoặc người dùng đổi ý. */
  const markSigningOut = (on: boolean): Promise<void> => (on ? chrome.storage.session.set({ [BBQ_SIGNING_OUT_KEY]: true }) : chrome.storage.session.remove(BBQ_SIGNING_OUT_KEY)).catch(() => {})
  const wasSigningOut = async (): Promise<boolean> => (await chrome.storage.session.get(BBQ_SIGNING_OUT_KEY).catch(() => ({}) as Record<string, unknown>))[BBQ_SIGNING_OUT_KEY] === true

  async function onLogout(): Promise<void> {
    await markSigningOut(true)
    await Promise.all([notes.flushEditor(15_000), calendarEvents.flush(5_000)])
    if (!notes.editorHoldsDraft() && (await readNoteDrafts(undefined, true)).length === 0) return signOutNow()
    // Chưa chọn gì thì chưa phải đã quyết: đóng cửa sổ đang hỏi không được tính là đồng ý, lần mở sau không tự đăng xuất.
    await markSigningOut(false)
    signOutLosesText.value = true
  }

  /**
   * Sau khi hết phiên: ở lại dashboard, chỉ còn kho của lúc chưa đăng nhập. A2: phần chưa gửi của người vừa thoát được cất đi trước, không hiện cho ai khác.
   * U43: không cần mạng — trước đây mất mạng là bỏ qua bước này, ghi chú vẫn đọc được.
   */
  async function showSignedOut(): Promise<void> {
    await leaveAccount().catch((e: unknown) => console.error('[BBQOne] Put-away failed:', e))
    if (isAuthenticated.value) return
    await noteDraftAccount()
    await Promise.all([folders.loadAll(true), notes.loadAll(true), calendarEvents.loadAll(true)])
    if (activeTab.value === 'bookmarks') await bookmarks.loadBackups() // tab dựng lại từ lúc kho chưa cất xong
  }

  async function signOutNow(): Promise<void> {
    await markSigningOut(true)
    // S2C1.6: chốt các xóa đang chờ Undo khi còn đăng nhập — Undo sau logout sẽ khôi phục ghi chú
    // của account vào local mode.
    await useUndoToastStore().commitAllPending().catch((e: unknown) => {
      console.warn('[BBQOne] Commit pending deletes before logout failed:', e)
    })
    // S2C1.5: seal + nạp lại RAM khi còn key, rồi mới quên trạng thái (xem watch(isAuthenticated)).
    await lockAccountNow({ clearSession: false })
    secure.lockAll()
    account.lock()
    account.clearStatus()
    await auth.logout()
    await showSignedOut()
  }

  function onGoLogin(): void {
    showLoginModal.value = true
  }

  async function onAccountUnlocked(): Promise<void> {
    // S2C1.5: draft bị từ chối lúc còn khóa → giờ áp được (mã hóa v2): reloadStores gọi maybeRestoreNoteDraft().
    await reloadStores()
    // S2C1.4: row plaintext bị giữ lại lúc khóa → giờ có key, đẩy lên dạng v2.
    scheduleAutoSync('account-unlocked')
    // Backup đang hiện dạng "đã mã hóa" → giờ có key, mở lại từ storage.
    if (conflictBackups.value.length > 0) await maybeShowConflictBackups(showConflictBackups.value)
  }

  // QC1: mở khóa thư mục → nháp và bản xung đột của nó giờ mới đọc được.
  watch(
    () => [folders.folders.filter((f) => f.is_secure && !secure.isFolderLocked(f.id)).length, secure.unlocks],
    ([open, unlocks], [openBefore, unlocksBefore]) => {
      if (open <= openBefore && unlocks === unlocksBefore) return
      void maybeRestoreNoteDraft().then(() => maybeShowConflictBackups())
    },
  )

  watch(() => notes.freedDrafts, () => void maybeRestoreNoteDraft())

  /** A3: vừa mở khóa bằng mật khẩu mới mà máy này còn chữ mang mật khẩu cũ → hỏi mật khẩu cũ. Đóng hộp = để lần mở khóa sau. */
  const formerFolderId = ref<string | null>(null)
  watch(() => secure.formerWaiting, (ids) => {
    formerFolderId.value = [...ids][0] ?? null
  })

  function onAccountUnlockClose(): void {
    account.unlockModalOpen = false
  }

  async function onLoginSuccess(): Promise<void> {
    showLoginModal.value = false
    // Reload data từ cloud sau khi đăng nhập thành công
    await reloadStores()
  }

  const syncBusy = computed(() => sync.status === 'syncing')

  /** Xanh khi vừa đồng bộ thành công (store = synced); mặc định khi idle. */
  const syncBadgeVariant = computed((): CloudSyncVariant => {
    if (!networkOnline.value && (notes.isDirty || sync.status === 'error')) return 'unsaved'
    if (sync.status === 'syncing') return 'syncing'
    if (notes.isDirty) return 'unsaved'
    if (sync.status === 'error') return 'error'
    if (sync.status === 'synced') return 'done'
    return 'idle'
  })

  async function onSync(): Promise<void> {
    if (syncBusy.value) return
    if (!networkOnline.value) return
    try {
      await sync.runManualSync()
    } catch {
      /* lastError set in store */
    }
  }

  const syncBadgeTitle = computed(() => {
    if (!networkOnline.value) {
      if (notes.isDirty) return t('app.sync.titleOfflinePending')
      return t('app.sync.titleOffline')
    }
    if (syncBusy.value) return t('app.sync.titleSyncing')
    const err = sync.lastError?.trim()
    if (sync.status === 'error' && err) return `${err} — ${t('app.sync.titleFailed')}`
    if (sync.status === 'error') return t('app.sync.titleFailed')
    return t('app.sync.titleReady')
  })

  /** Khi đang gõ SEARCH: chỉ hiện FOLDERS + NOTES, ẩn BODY để không lệch với note đang mở trước đó. */
  const isSearchActive = computed(() => notes.searchQuery.trim().length > 0)

  const noteListColumnStyle = computed(() =>
    isSearchActive.value
      ? { flex: '1 1 auto', minWidth: `${colW2.value}px` }
      : { width: `${colW2.value}px` },
  )

  const overdueGroups = computed(() =>
    groupOverdueIncompleteEvents(calendarEvents.events),
  )

  // U12: hộp thoại quá hạn KHÔNG tự bật nữa — mở từ chip lịch ("Đánh dấu xong"). Đóng / xác nhận chỉ
  // ẩn hộp thoại; chip vẫn đếm phần còn lại (computed theo calendar.events).
  async function onOverdueReminderConfirm(checkedIds: string[]): Promise<void> {
    if (checkedIds.length > 0) {
      await calendarEvents.markEventsDone(checkedIds)
    }
    showOverdueReminder.value = false
  }

  function onOverdueReminderClose(): void {
    showOverdueReminder.value = false
  }

  /** Lần lượt từng lượt: gọi lúc lượt trước còn chạy thì chờ rồi chạy tiếp (lần sau biết nhiều hơn: đã tải xong, đã mở khóa). */
  let draftRestoring: Promise<void> = Promise.resolve()
  function maybeRestoreNoteDraft(send = true): Promise<void> {
    draftRestoring = draftRestoring.then(async () => {
      await ownerSettled()
      if ((await restoreNoteDrafts(notesLoaded)) && send) void runBackgroundAutoSync('draft')
    }).catch((e: unknown) => console.error('[BBQOne] Note draft restore failed:', e))
    return draftRestoring
  }

  async function maybeShowConflictBackups(show = true): Promise<void> {
    const mine = screens.value
    const list = await openConflictBackupsForView(await listConflictBackups(isAuthenticated.value ? auth.user?.id : ''))
    if (mine !== screens.value) return // H5: người đó vừa ra trong lúc đang đọc
    // Bản của thư mục còn khóa: chưa xem được, chưa khôi phục được → đợi mở khóa thư mục.
    conflictBackups.value = list.filter((e) => !hasEnvelopeField(e.row) || conflictFolderGone(e) || !folders.isSecureFolder(conflictFolderId(e)))
    if (conflictBackups.value.length === 0) showConflictBackups.value = false
    else if (show) showConflictBackups.value = true
  }

  function conflictNote(entry: ConflictBackupEntry): { id: string; title: string; folder_id: string | null } | undefined {
    const noteId = entry.kind === 'note' ? entry.row.id : entry.row.note_id
    return notes.notes.find((n) => n.id === noteId)
  }
  const conflictFolderId = (entry: ConflictBackupEntry): string | null => conflictNote(entry)?.folder_id ?? (typeof entry.row.folder_id === 'string' ? entry.row.folder_id : null)
  /** H10: bản mã của thư mục không còn ở đâu nữa → không có gì để mở khóa. */
  const conflictFolderGone = (entry: ConflictBackupEntry): boolean => !!conflictFolderId(entry) && !folders.folders.some((f) => f.id === conflictFolderId(entry))

  /**
   * S2C1.2: backup lưu bản đã mã hóa. Thư mục / account mở khóa → giải mã để hiển thị/khôi phục
   * (chỉ trong RAM). Field không mở được giữ nguyên envelope → dialog che đi và entry không được Restore.
   */
  async function openConflictBackupsForView(
    list: ConflictBackupEntry[],
  ): Promise<ConflictBackupEntry[]> {
    const out: ConflictBackupEntry[] = []
    for (const entry of list) {
      if (entry.kind === 'calendar') {
        out.push(entry)
        continue
      }
      const row = { ...entry.row }
      const folderId = conflictFolderId(entry)
      for (const field of ['title', 'label', 'content'] as const) {
        const value = row[field]
        // Đang khóa, khóa khác hoặc hỏng → giữ envelope, entry thành không-Restore-được.
        if (typeof value === 'string') row[field] = await notes.openText(folderId, value).catch(() => openWithAnyFolder(value))
      }
      out.push({ ...entry, row })
    }
    return out
  }

  /** S3: ghi chú không còn thì không biết bản này thuộc thư mục bảo mật nào → thử khóa của các thư mục đang mở. */
  async function openWithAnyFolder(value: string): Promise<string> {
    for (const f of folders.folders) {
      if (!f.is_secure || secure.isFolderLocked(f.id)) continue
      const text = await notes.openText(f.id, value).catch(() => null)
      if (text !== null) return text
    }
    return value
  }

  function hasEnvelopeField(row: Record<string, unknown>): boolean {
    return ['title', 'label', 'content'].some(
      (f) => typeof row[f] === 'string' && isEncryptedEnvelope(row[f] as string),
    )
  }

  const restorableBackupIds = computed(() => {
    const ids = new Set<string>()
    for (const e of conflictBackups.value) {
      const rowId = String(e.row.id ?? '')
      if (!rowId) continue
      if (e.kind === 'calendar') {
        if (calendarEvents.events.some((ev) => ev.id === rowId)) ids.add(e.id)
        continue
      }
      // Restore một envelope = mã hóa chồng → hỏng ghi chú. Mở khóa xong mới Restore được.
      if (hasEnvelopeField(e.row)) continue
      const noteId = e.kind === 'note' ? rowId : String(e.row.note_id ?? '')
      const note = notes.notes.find((n) => n.id === noteId)
      if (!note) continue
      if (e.kind === 'note_body' && !notes.bodies.some((b) => b.id === rowId)) continue
      if (note.folder_id && secure.isFolderLocked(note.folder_id)) continue
      ids.add(e.id)
    }
    return ids
  })

  async function onConflictBackupRestore(entry: ConflictBackupEntry): Promise<void> {
    const rowId = String(entry.row.id ?? '')
    if (entry.kind !== 'calendar' && hasEnvelopeField(entry.row)) return
    try {
      if (entry.kind === 'note') {
        await notes.updateNote(rowId, {
          title: String(entry.row.title ?? ''),
          tags: Array.isArray(entry.row.tags) ? (entry.row.tags as string[]) : [],
        }, String(entry.row.title ?? ''))
      } else if (entry.kind === 'note_body') {
        await notes.updateBody(rowId, {
          label: String(entry.row.label ?? ''),
          content: String(entry.row.content ?? ''),
        }, String(entry.row.content ?? ''))
      } else {
        await calendarEvents.updateEvent(rowId, {
          title: String(entry.row.title ?? ''),
          description: String(entry.row.description ?? ''),
          is_done: Boolean(entry.row.is_done),
        })
      }
      await removeConflictBackup(entry.id)
      // M2: bản đang có vừa bị thay (đã truyền bản gốc ở trên → store cất lại) hiện luôn trong hộp, đổi ý thì lấy lại được.
      await maybeShowConflictBackups(showConflictBackups.value)
    } catch (e) {
      console.error('[BBQOne] Conflict backup restore failed:', e)
    }
    if (conflictBackups.value.length === 0) showConflictBackups.value = false
  }

  async function onConflictBackupDismiss(entry: ConflictBackupEntry): Promise<void> {
    await removeConflictBackup(entry.id)
    conflictBackups.value = conflictBackups.value.filter((e) => e.id !== entry.id)
    if (conflictBackups.value.length === 0) showConflictBackups.value = false
  }

  /** U6: bấm chip lịch / một sự kiện trong bảng → tab Lịch, nhảy đúng ngày đó. */
  async function onOpenCalendarFromAgenda(dateKey: string): Promise<void> {
    // Bỏ ô đang focus trước → bấm lại cùng ngày vẫn cuộn tới; chờ CalendarTab mount (đang ở tab khác)
    // để watch(gridFocusDateKey) của nó bắt được thay đổi.
    calendarEvents.gridFocusDateKey = null
    activeTab.value = 'calendar'
    await nextTick()
    calendarEvents.focusCalendarCellFromSearch(dateKey)
  }
</script>

<template>
  <div class="shell shell--dashboard">
    <!-- U34: header hết bề ngang, nổi trên thanh dọc; logo sát mép trái, cùng trục cột icon bên dưới. -->
    <header class="shell__header">
      <div class="shell__header-row shell__header-row--top">
        <div class="shell__header-left">
          <!-- U38: chỉ logo (Sir) — tên nằm ở alt + tooltip, ở tiêu đề trang và chân hộp Cài đặt. -->
          <img class="shell__brand-logo" :src="brandLogo" :srcset="brandLogoSrcset" alt="BBQOne" title="BBQOne" width="32" height="32" />
        </div>
        <!-- U6: lịch hôm nay / ngày mai gọn trong một chip (thay 2 banner xếp chồng dưới header). -->
        <div class="shell__header-mid">
          <CalendarAgendaChip
            v-if="dataReady"
            @open-calendar="onOpenCalendarFromAgenda"
            @review-overdue="showOverdueReminder = true"
          />
        </div>
        <div class="shell__header-right">
          <!-- U27: ☀ giao diện đứng trước ⚙ (Sir: Dark/Light › Setting › User). -->
          <ThemeModeToggle />
          <!-- Y5: ngôn ngữ đứng giữa ☀ và ⚙ (Sir: Dark/Light › VI/EN › Setting). -->
          <LangMenu />
          <!-- U24: ⚙ ngay trước tài khoản, như Gmail. -->
          <IconButton :label="t('app.aria.settings')" @click="showSettings = true">
            <AppIcon name="settings" :size="17" />
          </IconButton>
          <!-- U22: tài khoản đứng cuối, như avatar Gmail. -->
          <AccountMenu
            :signed-in="!isAnonymous"
            :email="accountEmail"
            @sign-in="onGoLogin"
            @sign-out="onLogout"
          />
        </div>
      </div>
    </header>

    <div class="shell__body">
      <!-- U20 / U28: thanh điều hướng dọc — chỉ icon, rê chuột / focus bàn phím hiện tooltip tên mục. -->
      <nav class="shell__rail">
        <div
          ref="tabsRef"
          class="shell__rail-items"
          role="tablist"
          aria-orientation="vertical"
          :aria-label="t('app.tabs.aria')"
          @keydown="onTabsKeydown"
        >
          <button
            v-for="tab in HEADER_TABS"
            :key="tab.id"
            type="button"
            role="tab"
            class="shell__rail-btn shell__rail-item"
            :class="{ 'shell__rail-item--active': activeTab === tab.id, 'shell__rail-item--tip-off': railTipOff === tab.id }"
            :aria-selected="activeTab === tab.id"
            :tabindex="activeTab === tab.id ? 0 : -1"
            :aria-label="t(tab.label)"
            @mousedown="railTipOff = tab.id"
            @mouseenter="railTipOff = null"
            @click="activeTab = tab.id"
          >
            <AppIcon :name="tab.icon" :size="20" />
            <span class="shell__rail-tip" aria-hidden="true">{{ t(tab.label) }}</span>
          </button>
        </div>
        <!-- U22 / U24 / U27: ☀ › ⚙ › tài khoản ở header (kiểu Gmail). U26: ☁ đồng bộ ở đáy thanh dọc. -->
        <div class="shell__rail-bottom">
          <!-- Cloud sync badge: chỉ hiện khi đã đăng nhập -->
          <CloudSyncStatusBadge
            v-if="!isAnonymous"
            :variant="syncBadgeVariant"
            :label="syncBadgeTitle"
            :disabled="syncBusy"
            @click="onSync"
          />
          <!-- Local pending badge: chỉ hiện khi anonymous -->
          <SyncStatusBadge v-if="isAnonymous" @sign-in="onGoLogin" />
        </div>
      </nav>

      <div class="shell__main">

        <OfflineBanner />
        <OldRowsNotice v-if="dataReady" />

        <p v-if="loadErrorLine" class="shell__error" role="alert">
          {{ loadErrorLine }}
        </p>

        <template v-if="dataReady">
          <!-- Tab: Notes (layout 3 cột hiện tại) -->
          <div v-show="activeTab === 'notes'" class="shell__grid">
            <Sidebar
              :key="`folders-${screens}`"
              v-model:renaming-folder-id="renamingFolderId"
              class="shell__col shell__col--folders"
            />
            <NoteList
              :key="`list-${screens}`"
              v-model:renaming-note-id="renamingNoteId"
              :active="activeTab === 'notes'"
              class="shell__col shell__col--notes"
              :class="{ 'shell__col--notes--search': isSearchActive }"
              :style="noteListColumnStyle"
            />
            <div
              v-show="!isSearchActive"
              class="shell__resize"
              :title="t('app.dragResize')"
              aria-hidden="true"
              @mousedown="onResizeStart($event)"
            />
            <div v-show="!isSearchActive" class="shell__col shell__col--editor">
              <NoteEditor ref="noteEditorRef" />
            </div>
          </div>

          <!-- Tab: Bookmark — chỉ mount khi user mở tab (modal PIN không phủ lên Notes). -->
          <div v-if="activeTab === 'bookmarks'" class="shell__grid shell__grid--full">
            <BookmarkTab :key="screens" class="shell__col--full" />
          </div>

          <div v-if="activeTab === 'calendar'" class="shell__grid shell__grid--full">
            <CalendarTab :key="screens" class="shell__col--full" />
          </div>

          <!-- A1: phải là v-if — rời tab là chữ + mật khẩu không còn trong trang. -->
          <div v-if="activeTab === 'crypto'" class="shell__grid shell__grid--full">
            <AesTool :key="screens" class="shell__col--full" />
          </div>
        </template>
        <DashboardSkeleton v-else class="shell__loading-skel" />
      </div>
    </div>

    <SettingsModal
      v-if="showSettings"
      :backup-focus="backupFocus"
      @close="showSettings = false; backupFocus = null"
      @lock-account="lockAccountNow()"
    />

    <!-- Login popup: hiện ngay trên dashboard thay vì navigate sang trang riêng -->
    <LoginModal v-if="showLoginModal" @close="showLoginModal = false" @success="onLoginSuccess" />

    <AccountUnlockModal
      :open="account.unlockModalOpen"
      @close="onAccountUnlockClose"
      @done="onAccountUnlocked"
    />

    <SecureFolderModal
      v-if="formerFolderId && !showConflictBackups"
      open
      mode="former"
      :folder-id="formerFolderId"
      @close="formerFolderId = null"
    />
    <CalendarOverdueReminderDialog
      :visible="showOverdueReminder"
      :groups="overdueGroups"
      @close="onOverdueReminderClose"
      @confirm="onOverdueReminderConfirm"
    />
    <ConflictBackupsDialog
      :visible="showConflictBackups"
      :entries="conflictBackups"
      :restorable-ids="restorableBackupIds"
      :note-title="(e: ConflictBackupEntry) => conflictNote(e)?.title ?? ''"
      :folder-gone="conflictFolderGone"
      @restore="onConflictBackupRestore"
      @dismiss="onConflictBackupDismiss"
      @close="showConflictBackups = false"
    />
    <RetroConfirm
      v-model:open="signOutLosesText"
      variant="danger"
      icon="log-out"
      :title="t('app.signOutUnsavedTitle')"
      :message="t('app.signOutUnsaved')"
      :confirm-label="t('app.signOutAnyway')"
      @confirm="signOutNow"
    />
    <WelcomeCard v-if="showWelcome" @close="onWelcomeClose" />
    <UndoToast />
  </div>
</template>

<style scoped>
  /* U34: cột = header hết bề ngang + thân (U20: thanh dọc + cột nội dung). */
  .shell {
    position: relative;
    display: flex;
    flex-direction: column;
    /* Bề rộng popup cố định: global.css (--popup-width); lưới có overflow-x khi hẹp hơn 3 cột */
    min-width: 0;
    min-height: 0;
    flex: 1 1 auto;
    width: 100%;
    height: 100%;
    max-height: 100%;
    overflow: hidden;
    background: var(--bg-primary);
  }

  /* Dashboard: accent xanh + wash rất nhẹ (spec: tránh gradient trang trí — chỉ tinh chỉnh header) */
  .shell--dashboard {
    --accent: var(--accent-dashboard);
    --search-hit-bg: var(--search-hit-dashboard);
    background-color: var(--bg-primary);
    background-image: radial-gradient(
      ellipse 130% 90% at 50% 0%,
      var(--bg-dashboard-radial) 0%,
      transparent 55%
    );
  }

  /* U34: lề trái 12 px → logo 32 px có tâm 28 px = giữa thanh dọc 56 px (logo ở trên, các mục ngay dưới).
     Nổi trên thanh dọc (z 30 > 20): bóng đổ rơi lên thanh dọc; bảng chip / menu tài khoản phủ lên nội dung. */
  .shell__header {
    position: relative;
    z-index: 30;
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 12px 14px 10px 12px;
    border-bottom: 1px solid var(--border);
    font-size: var(--font-size-sm);
    flex: 0 0 auto;
  }

  .shell--dashboard .shell__header {
    background:
      linear-gradient(180deg, var(--bg-dashboard-header-wash) 0%, transparent 72%),
      var(--bg-secondary);
    box-shadow:
      0 1px 0 var(--border),
      0 10px 28px var(--panel-ring);
  }

  .shell__header-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 12px;
  }

  .shell__header-row--top {
    flex-wrap: nowrap;
    align-items: center;
    min-width: 0;
    gap: 10px;
    min-height: 36px;
  }

  .shell__header-left {
    display: flex;
    align-items: center;
    flex: 0 1 auto;
    min-width: 0;
    gap: 10px;
  }

  .shell__body {
    display: flex;
    flex-direction: row;
    flex: 1 1 auto;
    min-width: 0;
    min-height: 0;
  }

  .shell__main {
    display: flex;
    flex-direction: column;
    flex: 1 1 auto;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
  }

  /* —— U20: thanh điều hướng dọc —— */
  .shell__rail {
    display: flex;
    flex-direction: column;
    align-items: center;
    flex: 0 0 56px;
    gap: 6px;
    padding: 12px 0 12px;
    border-right: 1px solid var(--border);
    background: var(--bg-secondary);
    /* U28: tooltip của mục nổi trên cột nội dung. */
    position: relative;
    z-index: 20;
  }

  /* U28: không còn ☰ phía trên. U34: thanh dọc nằm dưới header — mục đầu cách header 12 px (padding). */
  .shell__rail-items {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  /* U26: ☁ ở đáy thanh — cỡ như mục thanh dọc (component giữ nguyên nhãn / màu trạng thái). */
  .shell__rail-bottom {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    margin-top: auto;
  }

  .shell__rail-bottom :deep(button) {
    width: 40px;
    height: 36px;
  }

  .shell__rail-bottom :deep(svg) {
    width: 20px;
    height: 20px;
  }

  .shell__rail-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 40px;
    height: 36px;
    padding: 0;
    border: none;
    border-radius: var(--radius-pill);
    background: transparent;
    color: var(--text-secondary);
    cursor: pointer;
    transition:
      background 0.12s linear,
      color 0.12s linear;
  }

  .shell__rail-btn:hover {
    color: var(--text-primary);
    background: color-mix(in srgb, var(--text-primary) 7%, transparent);
  }

  .shell__rail-btn:focus-visible {
    outline: 2px solid var(--focus-ring);
    outline-offset: 1px;
  }

  /* Mục đang chọn: viên nền nhấn nhạt + icon màu nhấn (không tô đặc). */
  .shell__rail-item--active,
  .shell__rail-item--active:hover {
    color: var(--accent);
    background: color-mix(in srgb, var(--accent) 14%, transparent);
  }

  /* U28: tooltip tên mục — bên phải icon, nền đảo màu (hợp sáng + tối); hiện khi rê chuột / focus bàn phím. */
  .shell__rail-item {
    position: relative;
  }

  .shell__rail-tip {
    position: absolute;
    top: 50%;
    left: calc(100% + 10px);
    padding: 5px 9px;
    border-radius: 6px;
    background: var(--text-primary);
    color: var(--bg-primary);
    font-size: var(--font-size-xs);
    font-weight: 600;
    line-height: 1.2;
    white-space: nowrap;
    box-shadow: 0 2px 8px color-mix(in srgb, #000 18%, transparent);
    opacity: 0;
    pointer-events: none;
    transform: translate(-4px, -50%);
    transition:
      opacity 0.1s linear,
      transform 0.1s ease;
  }

  .shell__rail-item:hover .shell__rail-tip,
  .shell__rail-item:focus-visible .shell__rail-tip {
    opacity: 1;
    transform: translate(0, -50%);
    transition-delay: 0.15s;
  }

  /* P20: vừa bấm xong mà chuột còn nằm yên → ẩn tooltip kẻo che nội dung vừa mở; rê chuột vào lại thì hiện. */
  .shell__rail-item--tip-off:not(:focus-visible) .shell__rail-tip {
    opacity: 0;
    transition: none;
  }

  @media (prefers-reduced-motion: reduce) {
    .shell__rail-btn,
    .shell__rail-tip {
      transition: none;
    }
  }

  /* Icon toolbar bên phải */
  /* U21: hàng icon phẳng — bỏ "viên" bọc ngoài (hộp lồng hộp). */
  .shell__header-right {
    display: flex;
    flex-wrap: nowrap;
    align-items: center;
    justify-content: flex-end;
    gap: 2px;
    flex: 0 0 auto;
    min-width: 0;
  }

  /* U25: 32 px — cùng cỡ avatar / nút header; ảnh đã cắt sát viền (design/transparent-tight). */
  .shell__brand-logo {
    display: block;
    flex: 0 0 auto;
    width: 32px;
    height: 32px;
    /* U26: viền tóc theo hình — giao diện sáng, dải giấy trắng của logo không còn lẫn vào nền. */
    filter: drop-shadow(0 0 0.6px var(--brand-logo-edge));
  }

  /* Khoảng giữa nhóm tab và nhóm icon — chứa chip lịch (canh phải, sát nhóm icon). Không overflow:
     hidden — bảng chi tiết của chip phải tràn xuống dưới header. */
  .shell__header-mid {
    display: flex;
    justify-content: flex-end;
    flex: 1 1 32px;
    min-width: 0;
  }

  .shell__error {
    margin: 0;
    padding: 8px 12px;
    font-size: var(--font-size-sm);
    color: var(--danger);
    border-bottom: 1px solid var(--border);
    background: var(--bg-secondary);
    letter-spacing: 0.04em;
  }

  .shell__grid {
    flex: 1 1 auto;
    display: flex;
    flex-direction: row;
    align-items: stretch;
    min-height: 0;
    min-width: 0;
    /* Cột có width cố định; popup hẹp thì cuộn ngang thay vì cắt mất chữ */
    overflow-x: auto;
    overflow-y: hidden;
  }

  .shell__col--folders {
    flex: 0 0 180px;
    width: 180px;
    min-width: 180px;
    min-height: 0;
    overflow: hidden;
  }

  .shell__col--notes {
    flex-shrink: 0;
    min-height: 0;
    min-width: 0;
    overflow: hidden;
  }

  .shell__col--notes--search {
    flex-shrink: 1;
  }

  .shell__resize {
    flex: 0 0 5px;
    width: 5px;
    cursor: col-resize;
    align-self: stretch;
    background: transparent;
    z-index: 2;
  }

  .shell__resize:hover,
  .shell__resize:active {
    background: var(--accent);
    opacity: 0.35;
  }

  .shell__col--editor {
    display: flex;
    flex-direction: column;
    flex: 1 1 auto;
    min-width: 120px;
    min-height: 0;
    background: var(--bg-primary);
  }

  .shell__loading {
    flex: 1 1 auto;
    margin: 0;
    padding: 16px 12px;
  }

  .shell__loading-skel {
    flex: 1 1 auto;
    min-height: 0;
  }

  .shell__grid--full {
    flex-direction: column;
  }

  .shell__col--full {
    flex: 1 1 auto;
    min-height: 0;
    overflow: hidden;
  }

  .shell__sep-v {
    color: var(--border);
    padding: 0 2px;
  }
</style>
