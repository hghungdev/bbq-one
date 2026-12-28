import { FOLDER_KEY_LOCK, SYNC_LOCK } from '@/utils/webLock'

/** Chờ lượt gửi đang chạy tối đa chừng này: nó dừng ngay sau yêu cầu đang dở, mà mỗi yêu cầu tự hủy sau 12 giây. */
const MAX_WAIT_MS = 15_000

const lockManager = (): LockManager | undefined => (globalThis as { navigator?: { locks?: LockManager } }).navigator?.locks

let changingHere = 0
/** Lượt gửi hỏi trước mỗi hàng: có cửa sổ nào (kể cả cửa sổ khác) đang đổi khóa thư mục → dừng sớm, phần còn lại để lượt sau. */
export async function pushShouldYield(): Promise<boolean> {
  if (changingHere > 0) return true
  const held = (await lockManager()?.query?.())?.held ?? []
  return held.some((l) => l.name === FOLDER_KEY_LOCK)
}

/**
 * V2: đổi khóa thư mục (bật bảo mật, đổi mật khẩu) khi không có lượt gửi nào đang chạy. Lượt gửi đọc danh sách từ đầu lượt → chạy song song thì nó còn gửi nốt bản
 * đọc được của thư mục vừa bảo mật, hoặc bản mã của khóa cũ. Khóa FOLDER_KEY_LOCK giữ suốt lượt đổi: cửa sổ đóng giữa chừng thì trình duyệt tự nhả.
 */
export async function withPushPaused<T>(fn: () => Promise<T>): Promise<T> {
  const locks = lockManager()
  if (!locks) return fn()
  changingHere++
  try {
    return (await locks.request(FOLDER_KEY_LOCK, async () => {
      let started = false
      const run = (): Promise<T> => {
        started = true
        return fn()
      }
      try {
        return await locks.request(SYNC_LOCK, { signal: AbortSignal.timeout(MAX_WAIT_MS) }, run)
      } catch (e) {
        if (started) throw e
        return run() // lượt gửi kẹt ở cửa sổ khác: đừng bắt người dùng chờ mãi, máy chủ vẫn tự so giờ từng hàng
      }
    })) as T
  } finally {
    changingHere--
  }
}
