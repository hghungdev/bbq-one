/**
 * SEC-23: hẹn xóa clipboard sau khi chép nội dung bí mật (mục Mật khẩu & mã hóa).
 *
 * Trang chỉ gửi TÍN HIỆU cho service worker — không gửi, không lưu nội dung đã chép. Extension không có quyền đọc clipboard
 * nên lần xóa là "mù": hết giờ là ghi đè bằng một dấu cách dù clipboard đang chứa gì (background.ts › onAlarm).
 * SEC20b: BBQOne chép tiếp thứ KHÔNG bí mật thì hủy lần hẹn đang chờ — clipboard lúc đó không còn giữ bí mật.
 */

export const CLIPBOARD_CLEAR_ALARM = 'bbqone-clipboard-clear'
export const CLIPBOARD_CLEAR_DELAY_MINUTES = 1
export const CLIPBOARD_CLEAR_MESSAGE = 'schedule-clipboard-clear'
export const CLIPBOARD_CLEAR_CANCEL_MESSAGE = 'cancel-clipboard-clear'

export function isScheduleClipboardClearMessage(msg: unknown): boolean {
  return typeof msg === 'object' && msg !== null && (msg as { type?: unknown }).type === CLIPBOARD_CLEAR_MESSAGE
}

export function isCancelClipboardClearMessage(msg: unknown): boolean {
  return typeof msg === 'object' && msg !== null && (msg as { type?: unknown }).type === CLIPBOARD_CLEAR_CANCEL_MESSAGE
}

/** Service worker: tạo lại alarm cùng tên = tính lại 60 giây từ lần chép sau cùng. */
export async function scheduleClipboardClear(): Promise<void> {
  await chrome.alarms.create(CLIPBOARD_CLEAR_ALARM, { delayInMinutes: CLIPBOARD_CLEAR_DELAY_MINUTES })
}

/** Service worker: bỏ lần hẹn đang chờ (không có hẹn thì không làm gì). */
export async function cancelClipboardClear(): Promise<void> {
  await chrome.alarms.clear(CLIPBOARD_CLEAR_ALARM)
}

/** Trang (popup / tab): nhờ service worker hẹn giờ — popup đóng ngay sau khi chép thì alarm vẫn chạy. */
export async function requestClipboardClear(): Promise<void> {
  try {
    await chrome.runtime.sendMessage({ type: CLIPBOARD_CLEAR_MESSAGE })
  } catch (e) {
    console.warn('[BBQOne][clipboard] không hẹn được giờ xóa clipboard:', e)
  }
}

/** Trang (popup / tab): vừa chép thứ không bí mật → nhờ service worker hủy lần hẹn, kẻo xóa oan. */
export async function requestClipboardClearCancel(): Promise<void> {
  try {
    await chrome.runtime.sendMessage({ type: CLIPBOARD_CLEAR_CANCEL_MESSAGE })
  } catch (e) {
    console.warn('[BBQOne][clipboard] không hủy được giờ xóa clipboard:', e)
  }
}
