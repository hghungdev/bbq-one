import { defineStore } from 'pinia'
import { computed, ref, watch } from 'vue'
import { takeOldRows } from '@/composables/settleDataOwner'
import { BBQ_OLD_ROWS_KEY } from '@/constants/storage'
import { hideOldRowsNotice, oldRowsNotice, type OldRowsNotice } from '@/services/localFirst/oldStore.service'
import { useAuthStore } from '@/stores/auth'

/** QC10: dòng báo "còn dữ liệu cũ", hộp hỏi và mục trong Cài đặt dùng chung một trạng thái. */
export const useOldRowsStore = defineStore('oldRows', () => {
  const auth = useAuthStore()
  /** null = chưa biết là ai (mở lúc mất mạng, chưa đọc được phiên) → chưa nói gì. */
  const viewer = computed(() => (auth.isAuthenticated ? (auth.user?.id ?? null) : ''))
  const notice = ref<OldRowsNotice | null>(null)
  const asking = ref(false)
  /** Tăng mỗi lần phần cũ vừa vào tài khoản → App.vue nạp lại rồi đồng bộ. */
  const taken = ref(0)

  async function refresh(): Promise<void> {
    const who = viewer.value
    const next = who === null ? null : await oldRowsNotice(who).catch(() => null)
    if (who !== viewer.value) return
    notice.value = next
    if (!next?.offer) asking.value = false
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
  async function take(): Promise<void> {
    if (viewer.value && (await takeOldRows(viewer.value))) taken.value++
  }

  return { notice, asking, taken, refresh, hide, take }
})
