import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { BBQ_LUNAR_CALENDAR_KEY } from '@/constants/storage'

/** L1: chỉ `false` đã lưu mới là tắt — chưa có gì / giá trị lạ → bật (Sir: mặc định luôn bật). */
export function parseLunarEnabled(raw: unknown): boolean {
  return raw !== false
}

/** Tùy chọn hiển thị của tab Lịch — theo từng máy (`chrome.storage.local`), không đồng bộ. */
export const useCalendarPrefsStore = defineStore('calendarPrefs', () => {
  const lunarEnabled = ref(true)
  /** Chưa đọc xong kho thì chưa vẽ ngày âm — người đã tắt không thấy số âm nháy lên lúc mở. */
  const ready = ref(false)
  const showLunar = computed(() => ready.value && lunarEnabled.value)
  let listening = false

  async function init(): Promise<void> {
    try {
      const r = await chrome.storage.local.get(BBQ_LUNAR_CALENDAR_KEY)
      lunarEnabled.value = parseLunarEnabled(r[BBQ_LUNAR_CALENDAR_KEY])
    } catch {
      // Không đọc được kho → giữ mặc định (bật).
    }
    ready.value = true
    if (listening) return
    listening = true
    // Đổi ở trang BBQOne khác (popup ↔ tab) → trang này theo ngay.
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local' || !(BBQ_LUNAR_CALENDAR_KEY in changes)) return
      lunarEnabled.value = parseLunarEnabled(changes[BBQ_LUNAR_CALENDAR_KEY]?.newValue)
    })
  }

  async function setLunarEnabled(next: boolean): Promise<void> {
    lunarEnabled.value = next
    try {
      await chrome.storage.local.set({ [BBQ_LUNAR_CALENDAR_KEY]: next })
    } catch (e) {
      console.error(e)
    }
  }

  return { lunarEnabled, showLunar, init, setLunarEnabled }
})
