<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { storeToRefs } from 'pinia'
import SectionHeader from '@/components/ui/SectionHeader.vue'
import InlineSearch from '@/components/ui/InlineSearch.vue'
import AppIcon from '@/components/ui/AppIcon.vue'
import EmptyState from '@/components/ui/EmptyState.vue'
import RetroConfirm from '@/components/ui/RetroConfirm.vue'
import { bookmarksService } from '@/services/bookmarks.service'
import { useBookmarksStore } from '@/stores/bookmarks'
import { useLangStore } from '@/stores/uiLang'
import type { BookmarkGlobalHit } from '@/types/bookmark'
import { buildBookmarkBackupLabel } from '@/utils/bookmarkBackupLabel'
import { countBookmarkUrls, unwrapBookmarkRoot } from '@/utils/bookmarkTree'
import { countUnsafeBookmarks } from '@/utils/safeUrl'
import { deleteAllWord, isDeleteAllWordTyped } from '@/utils/deleteAllConfirm'
import SkeletonLoader from '@/components/ui/SkeletonLoader.vue'
import RetroInput from '@/components/ui/RetroInput.vue'
import BookmarkLink from './BookmarkLink.vue'
import BookmarkTree from './BookmarkTree.vue'

const bm = useBookmarksStore()
const langStore = useLangStore()
const { t } = langStore
const { lang } = storeToRefs(langStore)
const confirmRestore = ref(false)
const pendingRestoreId = ref<string | null>(null)
const confirmDeleteBackup = ref(false)
const pendingDeleteBackupId = ref<string | null>(null)
const confirmDeleteAll = ref(false)
/** B5, B6: suy từ bản đang chọn — xóa bản đó hay rời tab rồi quay lại thì tiêu đề, dòng tô sáng và cây luôn khớp nhau. */
const viewMode = computed<'live' | 'backups'>(() => (bm.selectedBackup ? 'backups' : 'live'))

async function loadBookmarkTabData(): Promise<void> {
  // B3: lượt khôi phục của lần mở trước còn chạy / vừa xong → chờ và báo kết quả (đã nạp lại cả hai cột).
  if (await bm.resumeRestore()) return
  await bm.loadLive()
  await bm.loadBackups()
}

// S3a: Bookmark PIN đã gỡ — mở tab là nạp dữ liệu (không còn cổng PIN).
onMounted(() => {
  void loadBookmarkTabData()
})

onBeforeUnmount(() => {
  if (!bm.loading) bm.notice = ''
})

const treeToShow = computed(() => bm.selectedBackup?.tree_json ?? bm.liveTree)

const displayTree = computed(() =>
  bookmarksService.filterBookmarkTreeByQuery(unwrapBookmarkRoot(treeToShow.value), bm.searchQuery),
)

const globalHits = computed(() =>
  bookmarksService.searchBookmarkGlobalHits(bm.searchQuery, bm.liveTree, bm.backups),
)

/** Hộp khôi phục: bản nào, bao nhiêu bookmark; SEC-4: báo trước số link không được khôi phục (javascript:, data:…). */
const pendingRestore = computed(() => {
  const bk = bm.backups.find((b) => b.id === pendingRestoreId.value)
  const tree = bk?.tree_json ?? []
  const unsafe = countUnsafeBookmarks(tree)
  return { label: bk?.label ?? '', n: countBookmarkUrls(tree) - unsafe, unsafe }
})
const currentCount = computed(() => countBookmarkUrls(bm.liveTree))

const pendingDeleteBackupLabel = computed(() => {
  const id = pendingDeleteBackupId.value
  const bk = id ? bm.backups.find((b) => b.id === id) : undefined
  return bk?.label ?? ''
})

const globalHitSections = computed(() => {
  const all = globalHits.value
  const sections: { sourceKey: string; label: string; hits: BookmarkGlobalHit[] }[] = []
  const liveHits = all.filter(h => h.sourceKey === 'live')
  if (liveHits.length > 0) {
    sections.push({ sourceKey: 'live', label: t('bookmark.live'), hits: liveHits })
  }
  for (const bk of bm.backups) {
    const hits = all.filter(h => h.sourceKey === bk.id)
    if (hits.length > 0) {
      sections.push({ sourceKey: bk.id, label: `${t('bookmark.backups')} · ${bk.label}`, hits })
    }
  }
  return sections
})

const isBookmarkSearchActive = computed(() => bm.searchQuery.trim().length > 0)

function focusSourceInTree(sourceKey: string): void {
  bm.selectedBackupId = sourceKey === 'live' ? null : sourceKey
  bm.clearBookmarkSearch()
}

/** Chọn backup ở cột trái: thoát GLOBAL SEARCH để xem cây backup (session search không còn chặn UI). */
function onBackupRowClick(id: string): void {
  bm.selectedBackupId = id
  bm.clearBookmarkSearch()
}

async function onRestoreClick(id: string): Promise<void> {
  bm.clearBookmarkSearch()
  bm.notice = ''
  pendingRestoreId.value = id
  // Bản không có bookmark nào: khôi phục = xóa sạch → báo, không hỏi.
  if (pendingRestore.value.n === 0) {
    bm.notice = t('bookmark.restoreEmpty')
    return
  }
  // Số bookmark hiện tại trong hộp phải là số lúc này (tab có thể mở đã lâu).
  await bm.loadLive()
  confirmRestore.value = true
}

function onDeleteBackupClick(id: string): void {
  bm.clearBookmarkSearch()
  pendingDeleteBackupId.value = id
  confirmDeleteBackup.value = true
}

async function onDeleteBackupConfirm(): Promise<void> {
  if (pendingDeleteBackupId.value) await bm.deleteBackup(pendingDeleteBackupId.value)
}

async function onRestoreConfirm(): Promise<void> {
  if (pendingRestoreId.value) await bm.restore(pendingRestoreId.value)
}

/** S11: gõ XOA / DELETE mới mở nút "Xóa tất cả"; xong báo số đã xóa + tên bản sao lưu tự tạo trước đó. */
const deleteAllTyped = ref('')
const deleteAllWordOk = computed(() => isDeleteAllWordTyped(deleteAllTyped.value, lang.value))

function openDeleteAll(): void {
  deleteAllTyped.value = ''
  bm.notice = ''
  confirmDeleteAll.value = true
}

async function onDeleteAllConfirm(): Promise<void> {
  if (!deleteAllWordOk.value) return
  confirmDeleteAll.value = false
  deleteAllTyped.value = ''
  const res = await bm.deleteAllFromBrowser()
  if (res) bm.notice = t('bookmark.deleteAllDone', { n: res.deleted, label: res.label })
}

const backupLabel = computed(() => buildBookmarkBackupLabel('manual'))

/** U35: "Sao lưu lần cuối" (chỉ trong phiên, sau khi bấm ☁↑) nằm trong tooltip ☁↑ thay vì một hàng riêng. */
const backupTitle = computed(() =>
  bm.lastBackupAt
    ? `${t('bookmark.backupNow')} · ${t('bookmark.lastBackup', { date: new Date(bm.lastBackupAt).toLocaleString('sv') })}`
    : t('bookmark.backupNow'),
)

/** REFRESH = đọc lại cây bookmark từ trình duyệt (chrome.bookmarks) và hiển thị LIVE — không tải lại danh sách backup từ server. */
async function onRefreshLive(): Promise<void> {
  bm.notice = ''
  await bm.loadLive()
  bm.selectedBackupId = null
  bm.clearBookmarkSearch()
}
</script>

<template>
  <div class="bm-tab">
    <p v-if="bm.error" class="bm-tab__error">{{ t('common.error') }} {{ bm.error }}</p>
    <p v-if="bm.notice" class="bm-tab__notice" role="status">{{ bm.notice }}</p>

    <div class="bm-tab__body">
      <!-- Cột trái: danh sách backup -->
      <div class="bm-tab__backups" @click.self="bm.clearBookmarkSearch()">
        <SectionHeader :label="t('bookmark.backups')" :meta="String(bm.backups.length)">
          <!-- U33: thêm một bản sao lưu — như ＋ ở đầu mục Thư mục / Ghi chú (U15), icon màu nhấn = hành động chính. -->
          <button
            type="button"
            class="ds-icon-action ds-icon-action--accent"
            :aria-label="backupTitle"
            :title="backupTitle"
            :disabled="bm.loading"
            @click="bm.backup(backupLabel)"
          >
            <AppIcon name="upload-cloud" />
          </button>
        </SectionHeader>
        <div
          v-if="bm.loading && bm.backups.length === 0"
          class="bm-tab__backups-skel"
          role="status"
          :aria-label="t('bookmark.loading')"
        >
          <div v-for="i in 3" :key="i" class="bm-tab__backup-skel-item">
            <SkeletonLoader variant="line" width="100%" height="12" rounded="6px" />
            <SkeletonLoader variant="line" width="60%" height="10" rounded="6px" />
          </div>
        </div>
        <EmptyState
          v-else-if="bm.backups.length === 0"
          compact
          icon="upload-cloud"
          :title="t('bookmark.noneYet')"
          :hint="t('bookmark.emptyHint')"
          :action-label="t('bookmark.backupNow')"
          :action-disabled="bm.loading"
          @action="bm.backup(backupLabel)"
        />
        <div
          v-for="bk in bm.backups"
          :key="bk.id"
          class="bm-tab__backup-item ds-row"
          :class="{ 'bm-tab__backup-item--active ds-row--selected': bm.selectedBackupId === bk.id }"
          @click="onBackupRowClick(bk.id)"
        >
          <!-- B7: nút thật để bàn phím tới được; cú bấm nổi lên cả dòng. -->
          <button type="button" class="bm-tab__backup-main" :aria-current="bm.selectedBackupId === bk.id || undefined">
            <span class="bm-tab__backup-label">{{ bk.label }}</span>
            <span class="bm-tab__backup-hint">{{ bk.browser_hint }}</span>
          </button>
          <!-- U15: ↶ / 🗑 kiểu chung — hiện khi rê chuột, đang chọn hoặc focus. -->
          <div class="bm-tab__backup-actions">
            <button
              type="button"
              class="ds-icon-action"
              :aria-label="t('bookmark.rstTitle')"
              :title="t('bookmark.rstTitle')"
              :disabled="bm.loading"
              @click.stop="onRestoreClick(bk.id)"
            >
              <AppIcon name="restore" />
            </button>
            <button
              type="button"
              class="ds-icon-action ds-icon-action--danger"
              :aria-label="t('bookmark.delTitle')"
              :title="t('bookmark.delTitle')"
              @click.stop="onDeleteBackupClick(bk.id)"
            >
              <AppIcon name="trash" />
            </button>
          </div>
        </div>
      </div>

      <!-- Cột phải: tree viewer -->
      <div class="bm-tab__tree-col">
        <!-- U35: ô tìm luôn hiện, ngay trên cây / KẾT QUẢ nó lọc (kiểu ô "Tìm trong tất cả ghi chú" — U11); tìm cả
             cây trình duyệt lẫn mọi bản sao lưu. ✕ của ô thay ✕ ở đầu KẾT QUẢ. Ctrl+F vẫn focus (U5). -->
        <div class="bm-tab__search">
          <InlineSearch
            persistent
            input-id="bbqone-bookmark-search"
            :query="bm.searchQuery"
            :focus-request="bm.searchFocusRequest"
            :placeholder="t('search.placeholderBookmarks')"
            :input-label="t('search.ariaBookmarks')"
            :open-label="t('search.openBookmarks')"
            :close-label="t('search.close')"
            @search="(q) => bm.setSearchQuery(q)"
            @clear="bm.clearBookmarkSearch()"
          />
        </div>
        <SectionHeader
          v-if="isBookmarkSearchActive"
          :label="t('bookmark.results')"
          :meta="String(globalHits.length)"
        />
        <SectionHeader
          v-else
          :label="viewMode === 'live' ? t('bookmark.live') : t('bookmark.backupView')"
          :meta="viewMode === 'live' ? undefined : (bm.selectedBackup?.label ?? '')"
        >
          <button
            v-if="viewMode === 'backups'"
            type="button"
            class="ds-text-action"
            @click="bm.selectedBackupId = null"
          >
            {{ t('bookmark.liveSwitchBtn') }}
          </button>
          <template v-else>
            <button
              type="button"
              class="ds-icon-action"
              :aria-label="t('bookmark.exportHtml')"
              :title="t('bookmark.exportHtml')"
              :disabled="bm.loading || bm.liveTree.length === 0"
              @click="bm.exportHTML()"
            >
              <AppIcon name="download" />
            </button>
            <button
              type="button"
              class="ds-icon-action"
              :aria-label="t('bookmark.refresh')"
              :title="t('bookmark.refresh')"
              :disabled="bm.loading"
              @click="onRefreshLive()"
            >
              <AppIcon name="refresh" />
            </button>
            <button
              type="button"
              class="ds-icon-action ds-icon-action--danger"
              :aria-label="t('bookmark.deleteAll')"
              :title="t('bookmark.deleteAll')"
              :disabled="bm.loading"
              @click="openDeleteAll"
            >
              <AppIcon name="trash" />
            </button>
          </template>
        </SectionHeader>
        <!-- B12: chỉ khi chưa có gì để hiện — đang sao lưu / tải lại thì giữ cây (thư mục đã gập, chỗ đang cuộn). -->
        <div
          v-if="bm.loading && treeToShow.length === 0"
          class="bm-tab__tree-skel"
          role="status"
          :aria-label="t('bookmark.loading')"
        >
          <div
            v-for="row in 8"
            :key="row"
            class="bm-tab__tree-skel-row"
            :class="[`bm-tab__tree-skel-row--depth-${row % 3}`]"
          >
            <SkeletonLoader variant="circle" width="14" height="14" />
            <SkeletonLoader
              variant="line"
              :width="`${72 - (row % 4) * 8}%`"
              height="12"
              rounded="6px"
            />
          </div>
        </div>
        <!-- Có ô SEARCH: quét LIVE + mọi backup -->
        <div v-else-if="isBookmarkSearchActive" class="bm-tab__global">
          <p v-if="globalHits.length === 0" class="bm-tab__empty">{{ t('bookmark.noMatchesAny') }}</p>
          <div v-else class="bm-tab__global-scroll">
            <section
              v-for="sec in globalHitSections"
              :key="sec.sourceKey"
              class="bm-tab__global-sec"
            >
              <div class="bm-tab__global-sec-head">
                <span class="bm-tab__global-sec-title">{{ sec.label }}</span>
                <button
                  type="button"
                  class="ds-text-action"
                  :title="t('bookmark.treeTitle')"
                  @click="focusSourceInTree(sec.sourceKey)"
                >
                  {{ t('bookmark.tree') }}
                </button>
              </div>
              <ul class="bm-tab__global-list">
                <li
                  v-for="h in sec.hits"
                  :key="`${sec.sourceKey}-${h.id}-${h.url}`"
                  class="bm-tab__global-row"
                >
                  <BookmarkLink :url="h.url" class="bm-tab__global-link">{{ h.title }}</BookmarkLink>
                  <span class="bm-tab__global-path">{{ h.path }}</span>
                </li>
              </ul>
            </section>
          </div>
        </div>
        <BookmarkTree v-else-if="displayTree.length" :nodes="displayTree" />
        <p v-else class="bm-tab__empty">{{ t('bookmark.noBookmarks') }}</p>
      </div>
    </div>

    <RetroConfirm
      v-model:open="confirmRestore"
      :message="t('bookmark.confirmRestore', { label: pendingRestore.label, n: pendingRestore.n })"
      :confirm-label="t('bookmark.rst')"
      @confirm="onRestoreConfirm"
    >
      <template v-if="currentCount > 0 || pendingRestore.unsafe > 0" #default>
        <p v-if="currentCount > 0" class="bm-tab__restore-note">
          {{ t('bookmark.confirmRestoreNote', { n: currentCount }) }}
        </p>
        <p v-if="pendingRestore.unsafe > 0" class="bm-tab__restore-unsafe" role="note">
          <AppIcon name="alert" :size="14" />
          {{ t('bookmark.restoreUnsafe', { n: pendingRestore.unsafe }) }}
        </p>
      </template>
    </RetroConfirm>
    <RetroConfirm
      v-model:open="confirmDeleteBackup"
      variant="danger"
      :title="t('bookmark.deleteBackup.title')"
      :message="t('bookmark.deleteBackup.warn', { label: pendingDeleteBackupLabel })"
      @confirm="onDeleteBackupConfirm"
    />
    <RetroConfirm
      v-model:open="confirmDeleteAll"
      variant="danger"
      :title="t('bookmark.deleteAll')"
      :message="t('bookmark.confirmDeleteAll')"
      :confirm-label="t('bookmark.deleteAllConfirmBtn')"
      :confirm-disabled="!deleteAllWordOk"
      @confirm="onDeleteAllConfirm"
    >
      <label class="bm-tab__type-confirm" for="bm-delete-all-word">
        {{ t('bookmark.deleteBackup.instrPre') }}
        <strong class="bm-tab__type-word">{{ deleteAllWord(lang) }}</strong>
        {{ t('bookmark.deleteBackup.instrPost') }}
      </label>
      <RetroInput
        id="bm-delete-all-word"
        v-model="deleteAllTyped"
        type="text"
        autocomplete="off"
        data-autofocus
        :placeholder="deleteAllWord(lang)"
        @keydown.enter.prevent="onDeleteAllConfirm"
      />
    </RetroConfirm>
  </div>
</template>

<style scoped>
.bm-tab__restore-unsafe {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  margin: 0;
  font-size: var(--font-size-sm);
  line-height: 1.4;
  color: var(--danger);
}

.bm-tab__restore-note {
  margin: 0;
  padding: 0 4px;
  font-size: var(--font-size-sm);
  line-height: 1.5;
  color: var(--text-secondary);
}
.bm-tab__restore-note + .bm-tab__restore-unsafe {
  margin-top: 10px;
}

.bm-tab__tree-skel {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 4px 4px 8px;
}

.bm-tab__tree-skel-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 6px 4px;
}

.bm-tab__tree-skel-row--depth-0 {
  padding-left: 4px;
}

.bm-tab__tree-skel-row--depth-1 {
  padding-left: 22px;
}

.bm-tab__tree-skel-row--depth-2 {
  padding-left: 40px;
}

.bm-tab__backups-skel {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 4px 2px;
}

.bm-tab__backup-skel-item {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px 10px;
  border: 1px solid color-mix(in srgb, var(--border) 60%, transparent);
  border-radius: var(--radius-md);
  background: color-mix(in srgb, var(--bg-panel) 40%, transparent);
}

.bm-tab {
  display: flex;
  flex-direction: column;
  height: 100%;
  overflow: hidden;
  background: var(--bg-primary);
}
/* U11: hàng phẳng (không khung) — nút chính đặc + nút chữ. */
.bm-tab__error {
  margin: 0;
  padding: 6px 12px;
  font-size: var(--font-size-sm);
  color: var(--danger);
  border-bottom: 1px solid var(--border);
}
.bm-tab__notice {
  margin: 0;
  padding: 6px 12px;
  font-size: var(--font-size-sm);
  color: var(--text-secondary);
  border-bottom: 1px solid var(--border);
}
.bm-tab__type-confirm {
  display: block;
  margin-bottom: 6px;
  font-size: var(--font-size-sm);
  color: var(--text-secondary);
}
.bm-tab__type-word {
  font-family: var(--font-mono);
  color: var(--danger);
}
.bm-tab__body {
  display: flex;
  flex: 1 1 auto;
  min-height: 0;
  overflow: hidden;
  /* U35: không còn hàng thanh công cụ — hai cột bắt đầu ngay dưới header. */
  padding: 12px;
  gap: 10px;
}
.bm-tab__backups {
  width: 200px;
  flex-shrink: 0;
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  overflow-y: auto;
  padding: 6px;
  background: var(--bg-panel);
}
.bm-tab__tree-col {
  flex: 1 1 auto;
  overflow-y: auto;
  padding: 6px;
  min-width: 0;
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  background: var(--bg-panel);
}

/* U35: ô tìm dính đầu khung khi cuộn cây dài (top −6px = lấp phần đệm của khung, cây không lộ phía trên). */
.bm-tab__search {
  position: sticky;
  top: -6px;
  z-index: 2;
  margin: -6px -6px 0;
  padding: 10px 8px 6px;
  background: var(--bg-panel);
}
.bm-tab__empty {
  margin: 0;
  padding: 8px 12px;
  font-size: var(--font-size-sm);
  color: var(--text-muted);
}
.bm-tab__backup-item {
  padding: 7px 8px 7px 12px;
  cursor: pointer;
  font-size: var(--font-size-sm);
  display: flex;
  align-items: flex-start;
  gap: 6px;
  margin-bottom: 2px;
}

.bm-tab__backup-item--active .bm-tab__backup-label {
  font-weight: 600;
}

.bm-tab__backup-main {
  flex: 1 1 auto;
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  padding: 0;
  border: 0;
  border-radius: var(--radius-sm);
  background: none;
  font: inherit;
  letter-spacing: inherit;
  text-align: left;
  cursor: pointer;
}

.bm-tab__backup-label {
  font-size: var(--font-size-sm);
  line-height: 1.35;
  color: var(--text-primary);
  word-break: break-word;
}
.bm-tab__backup-hint {
  font-size: var(--font-size-sm);
  color: var(--text-muted);
  letter-spacing: -0.012em;
}
.bm-tab__backup-actions {
  display: flex;
  flex: 0 0 auto;
  flex-shrink: 0;
  align-items: center;
  gap: 2px;
  opacity: 0;
  transition: opacity 0.12s linear;
}

.bm-tab__backup-item:hover .bm-tab__backup-actions,
.bm-tab__backup-item:focus-within .bm-tab__backup-actions,
.bm-tab__backup-item--active .bm-tab__backup-actions {
  opacity: 1;
}

@media (hover: none) {
  .bm-tab__backup-actions {
    opacity: 1;
  }
}
.bm-tab__global {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.bm-tab__global-scroll {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  padding-bottom: 8px;
}

.bm-tab__global-sec {
  margin-bottom: 10px;
  padding: 8px;
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  background: color-mix(in srgb, var(--bg-panel) 60%, transparent);
}

.bm-tab__global-sec-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 0 0 8px;
  margin-bottom: 6px;
}

.bm-tab__global-sec-title {
  font-size: var(--font-size-sm);
  font-weight: 600;
  color: var(--text-secondary);
  letter-spacing: -0.012em;
}

.bm-tab__global-list {
  list-style: none;
  margin: 0;
  padding: 0;
}

.bm-tab__global-row {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 7px 8px;
  border: 1px solid transparent;
  border-radius: var(--radius-md);
  font-size: var(--font-size-sm);
}

.bm-tab__global-row:hover {
  border-color: var(--accent-soft-border);
  background: var(--surface-accent-muted);
}

.bm-tab__global-link {
  align-self: flex-start;
  word-break: break-word;
}

.bm-tab__global-path {
  font-size: 10px;
  color: var(--text-muted);
  line-height: 1.35;
  word-break: break-word;
}
</style>
