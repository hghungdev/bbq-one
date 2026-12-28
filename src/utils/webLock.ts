/**
 * Mutex cross-context qua Web Locks API — popup, dashboard-tab và service worker của
 * extension chung origin nên chung lock scope. Môi trường không có Web Locks
 * (unit test Node) → chạy thẳng, không lock.
 */
export async function withWebLock<T>(name: string, fn: () => Promise<T>): Promise<T> {
  const locks = (globalThis as { navigator?: { locks?: LockManager } }).navigator?.locks
  if (!locks) return fn()
  return locks.request(name, fn) as Promise<T>
}

export const PENDING_DELETES_LOCK = 'bbqone-pending-deletes'
export const CONFLICT_BACKUPS_LOCK = 'bbqone-conflict-backups'
/** R5: đọc–gộp–ghi kho ghi chú / lịch: cửa sổ và đồng bộ nền không chen vào giữa lượt của nhau (chen vào thì bản ghi sau xóa mất bản ghi trước). */
export const NOTES_CACHE_LOCK = 'bbqone-notes-cache'
export const CALENDAR_CACHE_LOCK = 'bbqone-calendar-cache'
/** A2: đọc–sửa–ghi kho chờ gửi (`bbqone_local_*`). Lấy SAU hai khóa trên; bên trong chỉ được chờ CONFLICT_BACKUPS_LOCK và FORMER_SALTS_LOCK. */
export const LOCAL_STORE_LOCK = 'bbqone-local-store'
/** A3: salt cũ của thư mục bảo mật · nháp chờ mở khóa. */
export const FORMER_SALTS_LOCK = 'bbqone-former-salts'
export const HELD_DRAFTS_LOCK = 'bbqone-held-drafts'
/** R1: sổ các lượt ghi đã gửi (ownWrites.service). */
export const OWN_WRITES_LOCK = 'bbqone-own-writes'

/** D6: đang báo máy chủ thu hồi phiên vừa đăng xuất — đăng nhập ở cửa sổ nào cũng chờ. */
export const SIGN_OUT_LOCK = 'bbqone-sign-out'

/** N6/N9: serialize push-sync giữa popup + dashboard-tab + SW (syncInFlight chỉ per-context). */
export const SYNC_LOCK = 'bbqone-sync'

/** W2: đang đổi khóa thư mục — lượt gửi ở mọi cửa sổ thấy thì nhường (localFirst/pushGate). */
export const FOLDER_KEY_LOCK = 'bbqone-folder-key'

/** N13: serialize luồng copy qua offscreen document (create → sendMessage → close). */
export const OFFSCREEN_CLIPBOARD_LOCK = 'bbqone-offscreen-clipboard'

/** B3: một lượt ghi lớn vào bookmark của trình duyệt tại một thời điểm (khôi phục ở service worker / xóa tất cả). */
export const BOOKMARK_WRITE_LOCK = 'bbqone-bookmark-write'

/** Như withWebLock nhưng không chờ: khóa đang bị giữ → không chạy `fn`, trả `false`. */
export async function tryWebLock(name: string, fn: () => Promise<void>): Promise<boolean> {
  const locks = (globalThis as { navigator?: { locks?: LockManager } }).navigator?.locks
  if (!locks) {
    await fn()
    return true
  }
  return locks.request(name, { ifAvailable: true }, async (lock) => {
    if (!lock) return false
    await fn()
    return true
  }) as Promise<boolean>
}
