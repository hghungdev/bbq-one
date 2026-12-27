import { CALENDAR_EVENTS_CACHE_KEY } from '@/constants/calendar'
import { NOTE_BODIES_CACHE_KEY, NOTES_CACHE_KEY } from '@/constants/storage'

/** Các trường người dùng sửa được của mỗi loại hàng. */
const EDITABLE = {
  [NOTES_CACHE_KEY]: ['title', 'folder_id', 'tags'],
  [NOTE_BODIES_CACHE_KEY]: ['label', 'content'],
  [CALENDAR_EVENTS_CACHE_KEY]: ['title', 'description', 'event_date', 'is_done', 'position', 'color'],
} as const

type CachedRow = Record<string, unknown> & { id: string; updated_at: string; synced_at?: string | null }

/**
 * Ghi chú / sự kiện tạo lúc mất mạng nằm hai nơi: kho chờ gửi (`bbqone_local_*`) giữ bản LÚC VỪA TẠO, cache giữ bản đang dùng với mọi chữ gõ sau.
 * Nơi nào cần "bản chờ gửi" (đẩy lên máy chủ, cất khi đổi tài khoản) thì lấy theo cache nếu mới hơn.
 */
export async function readCachedRows(): Promise<Map<string, CachedRow>> {
  const all = await chrome.storage.local.get(Object.keys(EDITABLE))
  return new Map(Object.values(all).flatMap((rows) => (Array.isArray(rows) ? (rows as CachedRow[]) : [])).map((r) => [r.id, r]))
}

export function withCachedEdits<T extends { id: string; updated_at: string }>(row: T, cached: CachedRow | undefined): T {
  if (!cached || new Date(cached.updated_at) <= new Date(row.updated_at)) return row
  const fields = 'content' in row ? EDITABLE[NOTE_BODIES_CACHE_KEY] : 'event_date' in row ? EDITABLE[CALENDAR_EVENTS_CACHE_KEY] : EDITABLE[NOTES_CACHE_KEY]
  return { ...row, ...Object.fromEntries(['updated_at', ...fields].filter((f) => cached[f] !== undefined).map((f) => [f, cached[f]])) }
}
