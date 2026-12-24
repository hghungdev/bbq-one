/** Y4: ngôn ngữ giao diện mặc định theo trình duyệt — không gọi mạng, không cần quyền. */
export type UiLang = 'en' | 'vi'

/** 'vi', 'vi-VN', 'vi_VN'… (không khớp 'vie…', 'video'…). */
function isVietnamese(tag: unknown): boolean {
  return typeof tag === 'string' && /^vi(?:[-_]|$)/i.test(tag.trim())
}

/** Thuần: ngôn ngữ giao diện của Chrome hoặc bất kỳ ngôn ngữ ưu tiên nào là tiếng Việt → 'vi'; còn lại 'en'. */
export function pickDefaultLang(uiLanguage: unknown, languages: unknown): UiLang {
  if (isVietnamese(uiLanguage)) return 'vi'
  return Array.isArray(languages) && languages.some(isVietnamese) ? 'vi' : 'en'
}

/** Đọc từ trình duyệt (trang lẫn service worker); API nào thiếu / ném lỗi thì bỏ qua. */
export function detectDefaultLang(): UiLang {
  let ui: unknown
  let list: unknown
  try {
    ui = chrome.i18n.getUILanguage()
  } catch {
    ui = undefined
  }
  try {
    list = navigator.languages
  } catch {
    list = undefined
  }
  return pickDefaultLang(ui, list)
}

/** Giá trị trong kho (`ui_lang`) hợp lệ thì dùng; không thì mặc định theo trình duyệt. */
export function resolveUiLang(stored: unknown): UiLang {
  return stored === 'vi' || stored === 'en' ? stored : detectDefaultLang()
}
