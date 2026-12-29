import { defineStore } from 'pinia'
import { computed, ref, watch } from 'vue'
import { BBQ_OLD_ROWS_KEY } from '@/constants/storage'
import { hideOldRowsNotice, oldRowsNotice } from '@/services/localFirst/oldStore.service'
import { useAuthStore } from '@/stores/auth'

/** QC10: máy còn giữ phần cũ chưa rõ của ai — dòng báo ở màn chính, mục trong Cài đặt và câu báo sau khi sao lưu dùng chung một trạng thái. */
export const useOldRowsStore = defineStore('oldRows', () => {
  const auth = useAuthStore()
  /** null = chưa biết là ai (mở lúc mất mạng, chưa đọc được phiên) → chưa nói gì. */
  const viewer = computed(() => (auth.isAuthenticated ? (auth.user?.id ?? null) : ''))
  const notice = ref<{ hidden: boolean } | null>(null)

  async function refresh(): Promise<void> {
    const who = viewer.value
    const next = who === null ? null : await oldRowsNotice(who).catch(() => null)
    if (who === viewer.value) notice.value = next
  }
  watch(viewer, () => {
    notice.value = null
    void refresh()
  }, { immediate: true })
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[BBQ_OLD_ROWS_KEY]) void refresh()
  })

  async function hide(): Promise<void> {
    if (viewer.value !== null) await hideOldRowsNotice(viewer.value)
  }

  return { notice, refresh, hide }
})
