/**
 * SEC-23: hẹn xóa clipboard sau khi chép nội dung bí mật (mục Mật khẩu & mã hóa).
 *
 * Trang chỉ gửi TÍN HIỆU cho service worker — không gửi, không lưu nội dung đã chép. Extension không có quyền đọc clipboard
 * nên lần xóa là "mù": hết giờ là ghi đè bằng một dấu cách dù clipboard đang chứa gì (background.ts › onAlarm).
 */

export const CLIPBOARD_CLEAR_ALARM = 'bbqone-clipboard-clear'
export const CLIPBOARD_CLEAR_DELAY_MINUTES = 1
export const CLIPBOARD_CLEAR_MESSAGE = 'schedule-clipboard-clear'

export function isScheduleClipboardClearMessage(msg: unknown): boolean {
  return typeof msg === 'object' && msg !== null && (msg as { type?: unknown }).type === CLIPBOARD_CLEAR_MESSAGE
}

/** Service worker: tạo lại alarm cùng tên = tính lại 60 giây từ lần chép sau cùng. */
export async function scheduleClipboardClear(): Promise<void> {
  await chrome.alarms.create(CLIPBOARD_CLEAR_ALARM, { delayInMinutes: CLIPBOARD_CLEAR_DELAY_MINUTES })
}

/** Trang (popup / tab): nhờ service worker hẹn giờ — popup đóng ngay sau khi chép thì alarm vẫn chạy. */
export async function requestClipboardClear(): Promise<void> {
  try {
    await chrome.runtime.sendMessage({ type: CLIPBOARD_CLEAR_MESSAGE })
  } catch (e) {
    console.warn('[BBQOne][clipboard] không hẹn được giờ xóa clipboard:', e)
  }
}
