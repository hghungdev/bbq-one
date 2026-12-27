import { supabase } from './supabase'
import { findOwnWrite, rememberWrite, type OwnWrite } from './ownWrites.service'
import {
  acceptServerRow,
  coversRow,
  insertOnce,
  isSyncConflictError,
  nextLocalUpdatedAt,
  type OptimisticUpdateOptions,
  SyncConflictError,
  throwIfSyncConflict,
} from '@/utils/syncConflict'

/** RPC so giờ (migration 014) và các cột mà mỗi RPC ghi. */
const GUARDED = {
  notes: { rpc: 'bbq_update_note_if_current', columns: ['title', 'folder_id', 'tags'] },
  note_bodies: { rpc: 'bbq_update_note_body_if_current', columns: ['label', 'content'] },
  calendar_events: { rpc: 'bbq_update_calendar_event_if_current', columns: ['title', 'description', 'event_date', 'is_done', 'position', 'color'] },
} as const
export type GuardedTable = keyof typeof GUARDED

type Row = { updated_at: string; synced_at?: string | null }
const valuesOf = (table: GuardedTable, row: object): unknown[] => GUARDED[table].columns.map((c) => (row as Record<string, unknown>)[c])
const same = (a: unknown[], b: unknown[]): boolean => JSON.stringify(a.map((v) => v ?? null)) === JSON.stringify(b.map((v) => v ?? null))

/** Lượt gửi trước của máy này đã để lại đúng hàng này trên máy chủ? */
export function wroteBefore(table: GuardedTable, id: string, row: object): Promise<OwnWrite | null> {
  return findOwnWrite(id, valuesOf(table, row))
}

/**
 * Cập nhật có so giờ. Máy chủ báo giờ khác thì tải hàng đó về rồi mới kết luận (R1):
 * - đã có đúng thứ định ghi → xong, không phải xung đột;
 * - người dùng đang sửa trực tiếp (`retryOnConflictWithServerState`) → ý người dùng thắng, `beforeOverwrite` cất bản kia nếu cần;
 * - đồng bộ nền (`background`): bản trên máy chủ do chính máy này gửi, cũ hơn → ghi tiếp; mới hơn → nhận bản đó; của nơi khác → xung đột.
 * `expected` null = hàng tạo trên máy này, chưa từng nhận mốc của máy chủ (R6): xem máy chủ đang có gì trước, không ghi mù.
 */
export async function guardedUpdate<T extends Row>(o: {
  table: GuardedTable
  id: string
  expected: string | null
  row: T
  updates: Partial<T>
  options: OptimisticUpdateOptions
  /** Đồng bộ nền: giờ khác vì lý do vô hại, dù sổ không có. */
  harmless?: (fresh: T) => Promise<boolean>
}): Promise<T> {
  const { table, id, row, updates, options } = o
  const { rpc, columns } = GUARDED[table]
  const over = updates as Record<string, unknown>
  const target = (base: T): Record<string, unknown> => {
    const from = base as unknown as Record<string, unknown>
    return Object.fromEntries(columns.map((c) => [c, over[c] !== undefined ? over[c] : from[c]]))
  }
  const at = options.background ? row.updated_at : nextLocalUpdatedAt(row)
  const write = async (base: T, expected: string) => {
    const next = target(base)
    await rememberWrite(id, valuesOf(table, next), at)
    return supabase.rpc(rpc, {
      p_id: id,
      p_expected_updated_at: expected,
      ...Object.fromEntries(columns.map((c) => [`p_${c}`, next[c]])),
      p_synced_at: updates.synced_at ?? base.synced_at ?? new Date().toISOString(),
    })
  }

  let attempt = o.expected === null ? null : await write(row, o.expected)
  if (!attempt || (attempt.error && isSyncConflictError(attempt.error) && (options.background || options.retryOnConflictWithServerState))) {
    const { data, error } = await supabase.from(table).select('*').eq('id', id).single()
    // Người dùng đang sửa: để nơi gọi biết là "đã bị xóa ở máy khác". Mạng rớt giữa chừng: chưa kết luận gì, thử lại sau.
    if (error && !(attempt && options.background && error.code === 'PGRST116')) throw error
    if (!error) {
      const fresh = data as T
      const there = valuesOf(table, fresh)
      if (same(there, valuesOf(table, target(options.background ? row : fresh)))) return acceptServerRow(fresh)
      if (options.background) {
        const own = await findOwnWrite(id, there)
        if (own && new Date(own.at) > new Date(at)) return acceptServerRow(fresh)
        const harmless = own || (!attempt && coversRow(row, fresh)) || (await o.harmless?.(fresh))
        if (!harmless) throw new SyncConflictError()
        attempt = await write(row, fresh.updated_at)
      } else {
        await options.beforeOverwrite?.(fresh as unknown as Record<string, unknown>)
        attempt = await write(fresh, fresh.updated_at)
      }
    }
  }
  if (!attempt) throw new SyncConflictError() // không tới được: chưa gửi lần nào thì ở trên đã ghi, đã nhận hoặc đã ném
  throwIfSyncConflict(attempt.error)
  if (attempt.error) throw attempt.error
  return acceptServerRow(attempt.data as T)
}

/** Ghi sổ thứ sắp tạo / sắp đẩy bằng đường không so giờ → sau này gặp lại nó trên máy chủ thì biết là của mình. */
export function rememberRow(table: GuardedTable, row: { id: string; updated_at?: string }): Promise<void> {
  return rememberWrite(row.id, valuesOf(table, row), row.updated_at ?? new Date().toISOString())
}

/** Tạo hàng mới trên máy chủ (id do máy này đặt). */
export async function createRow<T extends Row>(table: GuardedTable, row: { id?: string } & Record<string, unknown>): Promise<T> {
  if (row.id) await rememberRow(table, row as { id: string })
  return acceptServerRow(await insertOnce<T>(supabase, table, row))
}
