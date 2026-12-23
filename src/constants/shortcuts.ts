/**
 * X1: nguồn duy nhất của mục Cài đặt › Phím tắt. Bảng chỉ LIỆT KÊ — phím được xử lý ở `onGlobalKeydown`
 * (pages/App.vue), AesTool.vue / SitePasswordPanel.vue và thanh địa chỉ; đổi phím ở đó thì sửa cả bảng.
 */
export interface AppShortcut {
  /** Mỗi phần tử là một `<kbd>`. */
  keys: readonly string[]
  labelKey: string
}

/** Lệnh có sẵn của Chrome: mở popup — không cần code ở service worker. */
export const GLOBAL_COMMAND = '_execute_action'
/** Khớp `commands._execute_action.suggested_key` trong manifest. */
export const DEFAULT_GLOBAL_SHORTCUT = 'Alt+Shift+O'

export const APP_SHORTCUTS: readonly AppShortcut[] = [
  { keys: ['Ctrl', 'F'], labelKey: 'shortcuts.search' },
  { keys: ['Ctrl', 'N'], labelKey: 'shortcuts.newNote' },
  { keys: ['Ctrl', 'S'], labelKey: 'shortcuts.save' },
  { keys: ['F2'], labelKey: 'shortcuts.rename' },
  { keys: ['Ctrl', 'Enter'], labelKey: 'shortcuts.runCrypto' },
  { keys: ['Esc'], labelKey: 'shortcuts.close' },
  { keys: ['↑', '↓'], labelKey: 'shortcuts.rail' },
  { keys: ['bbq', 'Space'], labelKey: 'shortcuts.omnibox' },
  { keys: ['Alt', 'Enter'], labelKey: 'shortcuts.omniboxCopy' },
]

/**
 * Tách chuỗi `chrome.commands.getAll()` trả về thành từng phím: `Alt+Shift+O` → 3 phím; macOS trả ký hiệu dính liền
 * (`⇧⌘Y`) → từng ký hiệu bổ trợ rồi phần còn lại. Chưa gán → [].
 */
export function splitShortcut(shortcut: string | null | undefined): string[] {
  return (shortcut ?? '')
    .split('+')
    .flatMap((part) => part.split(/([⌃⌥⇧⌘])/))
    .map((key) => key.trim())
    .filter((key) => key !== '')
}
