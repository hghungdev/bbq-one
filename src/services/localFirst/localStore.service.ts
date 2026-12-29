import { readCachedRows } from './cachedEdits'
import { changeLate, type LateWrite } from '@/services/localFirst/foreignStash'
import { LOCAL_STORAGE_KEYS } from '@/types/localFirst'
import { LOCAL_STORE_LOCK, withWebLock } from '@/utils/webLock'

/**
 * T4: id mà cửa sổ này đang xóa hoặc đã xóa khỏi máy chủ. Lượt gửi kho chờ đang chạy dựa vào đây: chưa gửi thì thôi, vừa gửi xong thì xóa lại.
 * Id là UUID không tái dùng → không cần dọn.
 */
const deletedIds = new Set<string>()
export const isDeletedHere = (id: string): boolean => deletedIds.has(id)
/** Đánh dấu TRƯỚC khi gọi máy chủ; máy chủ báo lỗi (hàng được trả lại) thì gỡ dấu. */
export async function whileDeleting(id: string, remove: () => Promise<void>): Promise<void> {
  deletedIds.add(id)
  try {
    await remove()
  } catch (e) {
    deletedIds.delete(id)
    throw e
  }
}

/**
 * Generic wrapper around chrome.storage.local with type safety.
 * All local data is stored as JSON arrays under a stable key.
 */
export const localStore = {
  /**
   * Get an array stored under key. Returns empty array if not present.
   */
  async getArray<T>(key: string): Promise<T[]> {
    const result = await chrome.storage.local.get(key)
    const value = result[key]
    return Array.isArray(value) ? (value as T[]) : []
  },

  /**
   * Replace entire array under key.
   */
  async setArray<T>(key: string, value: T[]): Promise<void> {
    await chrome.storage.local.set({ [key]: value })
  },

  /** A2: đọc–sửa–ghi trong một khóa: hai lượt sửa cùng lúc không xóa mất phần của nhau, lượt gửi còn dở không ghi danh sách cũ lên kho vừa cất đi. H12: `late` → xem changeLate. */
  change<T>(key: string, fn: (rows: T[]) => T[], late?: LateWrite): Promise<void> {
    return withWebLock(LOCAL_STORE_LOCK, async () => {
      if (await changeLate(key, fn, late)) return
      if (late?.ifCached !== undefined && !(await readCachedRows()).has(late.ifCached)) return
      await this.setArray(key, fn(await this.getArray<T>(key)))
    })
  },

  /**
   * Append item to array under key. QC1: cùng `id` đã có (tạo lại sau khi bị ngắt giữa chừng) → thay, không đẻ bản trùng.
   */
  async pushItem<T extends { id: string }>(key: string, item: T, late?: LateWrite): Promise<void> {
    await this.change<T>(key, (rows) => [...rows.filter((x) => x.id !== item.id), item], late)
  },

  /**
   * Remove all data for given keys (used after successful sync).
   */
  async clearKeys(keys: string[]): Promise<void> {
    await chrome.storage.local.remove(keys)
  },

  /**
   * Clear all bbqone_local_* keys.
   */
  async clearAllLocal(): Promise<void> {
    await this.clearKeys(Object.values(LOCAL_STORAGE_KEYS))
  },
}
