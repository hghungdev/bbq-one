import { ensureLocalDataOwnership, putAwayAccountRows, type OwnershipCheckResult } from '@/services/localFirst/dataOwner.service'
import { setStoreOpenedFor, STORE_OWNER_KEYS, storeOwner } from '@/services/localFirst/foreignStash'
import { claimOldRows, settleOldStore } from '@/services/localFirst/oldStore.service'
import { useAuthStore } from '@/stores/auth'
import { useCalendarEventsStore } from '@/stores/calendarEvents'
import { useFoldersStore } from '@/stores/folders'
import { useNotesStore } from '@/stores/notes'
import { CALENDAR_CACHE_LOCK, NOTES_CACHE_LOCK, withWebLock } from '@/utils/webLock'

/** Người mà cửa sổ này đã (hoặc đang) dọn kho cho. */
let settledFor: string | null = null
let queue: Promise<unknown> = Promise.resolve()

function enqueue<T>(step: () => Promise<T>): Promise<T> {
  const run = queue.then(step)
  queue = run.catch(() => {})
  return run
}
/** Giữ cả hai khóa ghi kho: không lượt ghi nào chen vào giữa lúc dọn và lúc quên. */
const withStores = <T>(fn: () => Promise<T>): Promise<T> => withWebLock(NOTES_CACHE_LOCK, () => withWebLock(CALENDAR_CACHE_LOCK, fn))

/**
 * T1: MỘT cửa vào cho việc đổi người dùng trên cùng máy. Kho còn mang tên người trước → cất phần chưa gửi dưới tên người đó, dọn kho, quên hàng trong RAM; xong rồi
 * mới trả về. Ai sắp đọc kho, áp nháp, tải về hay gửi đi cho người vừa đăng nhập đều phải chờ. Gọi bao nhiêu lần cũng được: đã đúng chủ thì chỉ là một lần đọc.
 */
export const settleDataOwner = (userId: string): Promise<OwnershipCheckResult> => enqueue(() => settle(userId))

async function settle(userId: string): Promise<OwnershipCheckResult> {
  await settleOldStore()
  const onDisk = await readOwner()
  if (onDisk === userId && settledFor === userId) return { status: 'same-owner', restoredOwnStash: false }
  settledFor = userId
  // '' = kho của lúc chưa đăng nhập, sắp thành của người này (D1).
  const sameOwner = onDisk === null || onDisk === '' || onDisk === userId
  // Cửa sổ khác đã dọn kho rồi, nhưng RAM ở đây có thể vẫn là hàng của người trước.
  if (sameOwner && onDisk !== null) forgetAll(onDisk)
  return withStores(async () => {
    const result = await ensureLocalDataOwnership(userId)
    setStoreOpenedFor(userId)
    // Lượt đọc / tải nào bắt đầu trước đây mà về sau thì bị bỏ (xem forgetRows).
    if (!sameOwner) forgetAll()
    return result
  })
}

/**
 * A2: không còn ai đăng nhập ở cửa sổ này → cất kho của người vừa thoát, quên hàng trong RAM. Gọi trước khi nạp kho dạng chưa đăng nhập, bao nhiêu lần cũng được: chỉ
 * lần đầu sau mỗi phiên là cất cả kho, sau đó kho là của lúc chưa đăng nhập. D3: nhiều cửa sổ thì cửa sổ đầu tiên cất, các cửa sổ sau chỉ quên RAM.
 */
export const leaveAccount = (): Promise<void> =>
  enqueue(async () => {
    if (useAuthStore().isAuthenticated) return // vừa đăng nhập lại trong lúc chờ tới lượt: kho đang mở là của phiên mới, settle() lo
    await settleOldStore()
    const left = settledFor
    settledFor = null
    await withStores(async () => {
      await putAwayAccountRows(left)
      setStoreOpenedFor(null)
      if (left !== null) forgetAll()
    })
  })

/** QC10: người đang đăng nhập nhận phần cũ chưa rõ của ai. Kho đổi dưới chân RAM như khi cửa sổ khác ghi: nơi gọi nạp lại từ kho rồi đồng bộ. */
export const takeOldRows = (userId: string): Promise<boolean> => enqueue(async () => settledFor === userId && (await claimOldRows(userId)))

function forgetAll(keepFor?: string): void {
  useNotesStore().forgetRows(keepFor)
  useFoldersStore().forgetRows(keepFor)
  useCalendarEventsStore().forgetRows(keepFor)
}

async function readOwner(): Promise<string | null> {
  const owner = storeOwner(await chrome.storage.local.get(STORE_OWNER_KEYS))
  return typeof owner === 'string' ? owner : null
}

/** Chủ kho vừa đổi sang `owner` là do chính cửa sổ này dọn → RAM ở đây đã sạch, không phải tải lại trang. */
export const settledHere = (owner: unknown): boolean => settledFor !== null && owner === settledFor
