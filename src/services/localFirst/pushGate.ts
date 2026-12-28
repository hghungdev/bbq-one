import { SYNC_LOCK } from '@/utils/webLock'

/** Chờ lượt gửi đang chạy tối đa chừng này: nó dừng ngay sau yêu cầu đang dở, mà mỗi yêu cầu tự hủy sau 12 giây. */
const MAX_WAIT_MS = 15_000

let waiting = 0
/** Lượt gửi hỏi trước mỗi hàng: có việc cần kho đứng yên đang chờ → dừng sớm, phần còn lại để lượt sau. */
export const pushShouldYield = (): boolean => waiting > 0

/**
 * V2: đổi khóa thư mục (bật bảo mật, đổi mật khẩu) khi không có lượt gửi nào đang chạy. Lượt gửi đọc danh sách từ đầu lượt → chạy song song thì nó còn gửi nốt bản
 * đọc được của thư mục vừa bảo mật, hoặc bản mã của khóa cũ.
 */
export async function withPushPaused<T>(fn: () => Promise<T>): Promise<T> {
  const locks = (globalThis as { navigator?: { locks?: LockManager } }).navigator?.locks
  if (!locks) return fn()
  waiting++
  let started = false
  const run = (): Promise<T> => {
    started = true
    waiting--
    return fn()
  }
  try {
    return (await locks.request(SYNC_LOCK, { signal: AbortSignal.timeout(MAX_WAIT_MS) }, run)) as T
  } catch (e) {
    if (started) throw e
    return run() // lượt gửi kẹt ở cửa sổ khác: đừng bắt người dùng chờ mãi, máy chủ vẫn tự so giờ từng hàng
  }
}
