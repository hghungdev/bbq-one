import { BBQ_DATA_OWNER_USER_ID_KEY } from '@/constants/storage'
import { ensureLocalDataOwnership, type OwnershipCheckResult } from '@/services/localFirst/dataOwner.service'
import { useCalendarEventsStore } from '@/stores/calendarEvents'
import { useFoldersStore } from '@/stores/folders'
import { useNotesStore } from '@/stores/notes'
import { CALENDAR_CACHE_LOCK, NOTES_CACHE_LOCK, withWebLock } from '@/utils/webLock'

/** Người mà cửa sổ này đã (hoặc đang) dọn kho cho. */
let settledFor: string | null = null
let queue: Promise<unknown> = Promise.resolve()

/**
 * T1: MỘT cửa vào cho việc đổi người dùng trên cùng máy. Kho còn mang tên người trước → cất phần chưa gửi dưới tên người đó, dọn kho, quên hàng trong RAM; xong rồi
 * mới trả về. Ai sắp đọc kho, áp nháp, tải về hay gửi đi cho người vừa đăng nhập đều phải chờ. Gọi bao nhiêu lần cũng được: đã đúng chủ thì chỉ là một lần đọc.
 */
export function settleDataOwner(userId: string): Promise<OwnershipCheckResult> {
  const run = queue.then(() => settle(userId))
  queue = run.catch(() => {})
  return run
}

async function settle(userId: string): Promise<OwnershipCheckResult> {
  const onDisk = await readOwner()
  if (onDisk === userId && settledFor === userId) return { status: 'same-owner', restoredOwnStash: false }
  settledFor = userId
  if (onDisk === null || onDisk === userId) {
    // Cửa sổ khác đã dọn kho rồi, nhưng RAM ở đây có thể vẫn là hàng của người trước.
    if (onDisk) forgetAll(userId)
    return ensureLocalDataOwnership(userId)
  }
  // Giữ cả hai khóa ghi kho: không lượt ghi nào của người cũ chen vào giữa lúc dọn và lúc quên.
  return withWebLock(NOTES_CACHE_LOCK, () =>
    withWebLock(CALENDAR_CACHE_LOCK, async () => {
      const result = await ensureLocalDataOwnership(userId)
      // Lượt đọc / tải nào bắt đầu trước đây mà về sau thì bị bỏ (xem forgetRows).
      forgetAll()
      return result
    }),
  )
}

function forgetAll(keepFor?: string): void {
  useNotesStore().forgetRows(keepFor)
  useFoldersStore().forgetRows(keepFor)
  useCalendarEventsStore().forgetRows(keepFor)
}

async function readOwner(): Promise<string | null> {
  const owner: unknown = (await chrome.storage.local.get(BBQ_DATA_OWNER_USER_ID_KEY))[BBQ_DATA_OWNER_USER_ID_KEY]
  return typeof owner === 'string' ? owner : null
}

/** Chủ kho vừa đổi sang `owner` là do chính cửa sổ này dọn → RAM ở đây đã sạch, không phải tải lại trang. */
export const settledHere = (owner: unknown): boolean => settledFor !== null && owner === settledFor
