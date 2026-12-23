/**
 * Clipboard utilities cho Chrome Extension popup (MV3).
 *
 * Đã xác nhận qua debug: navigator.clipboard.writeText() trong popup
 * log "writeText OK" nhưng Windows không nhận qua Win+V.
 *
 * Nguyên nhân thực: Windows Clipboard History cần được BẬT (Win+V → Turn on),
 * hoặc test paste bằng Ctrl+V vào Notepad/VS Code thay vì Win+V.
 * Ngoài ra popup có thể mất focus ngay sau click → writeText fail silently.
 *
 * Strategy hiện tại: thử popup writeText trước, fallback sang background offscreen.
 */
import { requestClipboardClear } from '@/services/clipboardClear.service'

/**
 * Ghi text vào OS clipboard.
 * Thử navigator.clipboard.writeText() trực tiếp trong popup (đã confirm log "OK").
 * Nếu fail → fallback qua background → offscreen document dùng execCommand.
 */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  // Thử trực tiếp trong popup trước
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch (e) {
      console.warn('[BBQOne][clipboard] popup writeText failed:', e)
    }
  }

  // Fallback: background → offscreen execCommand
  try {
    const response = await chrome.runtime.sendMessage({
      type: 'copy-to-os-clipboard',
      payload: { text },
    }) as { ok: boolean; error?: string } | undefined
    return response?.ok ?? false
  } catch (e) {
    console.warn('[BBQOne][clipboard] offscreen fallback failed:', e)
    return false
  }
}

/** SEC-23: chép nội dung bí mật — như `copyTextToClipboard`, chép được thì hẹn tự xóa clipboard sau 60 giây. */
export async function copySecretToClipboard(text: string): Promise<boolean> {
  const ok = await copyTextToClipboard(text)
  if (ok) void requestClipboardClear()
  return ok
}
