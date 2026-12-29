import { supabase } from './supabase'
import { mfaService } from '@/services/mfa.service'
import { readCachedRows } from './localFirst/cachedEdits'
import { confirmWrite, forgetWrite, isOwn, printOf, NOTE_COLUMNS, readWrites, rememberWrite, sentByWindow } from './ownWrites.service'
import {
  acceptServerRow,
  CodeNeededError,
  coversRow,
  FolderSealedError,
  insertOnce,
  isSyncConflictError,
  nextLocalUpdatedAt,
  type OptimisticUpdateOptions,
  SyncConflictError,
  throwIfSyncConflict,
} from '@/utils/syncConflict'
import { isFolderEnvelope } from '@/utils/secureCrypto'

/** RPC so giờ (migration 014) và các cột mà mỗi RPC ghi. */
const GUARDED = {
  notes: { rpc: 'bbq_update_note_if_current', columns: NOTE_COLUMNS },
  note_bodies: { rpc: 'bbq_update_note_body_if_current', columns: ['label', 'content'] },
  calendar_events: { rpc: 'bbq_update_calendar_event_if_current', columns: ['title', 'description', 'event_date', 'is_done', 'position', 'color'] },
} as const
export type GuardedTable = keyof typeof GUARDED
/** Số lần xem lại máy chủ trước khi chịu là có nơi khác đang sửa liên tục. */
const ROUNDS = 3

type Row = { updated_at: string; synced_at?: string | null }
const valuesOf = (table: GuardedTable, row: object): unknown[] => GUARDED[table].columns.map((c) => (row as Record<string, unknown>)[c])
const same = (a: unknown[], b: unknown[]): boolean => JSON.stringify(a.map((v) => v ?? null)) === JSON.stringify(b.map((v) => v ?? null))

/** Bản đang có của hàng này là do cửa sổ `owner` gửi? Tên ghi chú, hàng chưa đồng bộ: giờ không nói lên điều gì (lưu nội dung cũng đổi giờ của tên) → chỉ so chữ. */
export async function wroteBefore(table: GuardedTable, id: string, row: Row, owner: string | undefined): Promise<boolean> {
  const print = await printOf(valuesOf(table, row))
  const timed = table !== 'notes' && row.synced_at === row.updated_at
  return sentByWindow((await readWrites(id)).find((w) => (timed ? isOwn(w, print, row.updated_at) : !w.base && w.print === print)), owner)
}

/**
 * Q2: bản đang có là do MÁY NÀY gửi (cửa sổ nào, hay service worker, cũng được)? `sealed`: thư mục bảo mật / tài khoản mã hóa — sổ ghi dấu của bản mã, còn RAM giữ chữ đã mở → so bằng
 * bản mã của đúng hàng đó trên đĩa (tải về thế nào thì nằm vậy).
 */
export async function sentFromHere(table: GuardedTable, row: Row & { id: string }, sealed: boolean): Promise<boolean> {
  const stored = sealed ? (await readCachedRows()).get(row.id) : row
  if (stored?.updated_at !== row.updated_at) return false
  const print = await printOf(valuesOf(table, stored))
  return (await readWrites(row.id)).some((w) => isOwn(w, print, row.updated_at))
}

/** Nơi này từng thấy đúng nội dung này (tự gửi, hoặc bắt đầu sửa từ nó)? */
export async function knewBefore(table: GuardedTable, id: string, row: object): Promise<boolean> {
  const print = await printOf(valuesOf(table, row))
  return (await readWrites(id)).some((w) => w.print === print)
}

/**
 * Cập nhật có so giờ. Máy chủ báo giờ khác thì tải hàng đó về rồi mới kết luận (R1):
 * - đã có đúng thứ định ghi → xong, không phải xung đột;
 * - người dùng đang sửa trực tiếp (`retryOnConflictWithServerState`) → ý người dùng thắng, `beforeOverwrite` cất bản kia nếu cần;
 * - đồng bộ nền (`background`): bản trên máy chủ do chính máy này gửi, cũ hơn → ghi tiếp; mới hơn → nhận bản đó; ở đây thật ra không đổi gì → nhận bản đó;
 *   của nơi khác → xung đột.
 * `expected` null = hàng tạo trên máy này, chưa từng nhận mốc của máy chủ (R6): xem máy chủ đang có gì trước, không ghi mù.
 */
export async function guardedUpdate<T extends Row>(o: {
  table: GuardedTable
  id: string
  expected: string | null
  row: T
  updates: Partial<T>
  options: OptimisticUpdateOptions
  /** Đồng bộ nền: giờ khác vì lý do vô hại, dù sổ không có. T8: chỉ hỏi khi nội dung trên máy chủ là thứ nơi này đã biết (hoặc không có gì để so). */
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
    const sending = await rememberWrite(id, valuesOf(table, next), at)
    const reply = await supabase.rpc(rpc, {
      p_id: id,
      p_expected_updated_at: expected,
      ...Object.fromEntries(columns.map((c) => [`p_${c}`, next[c]])),
      p_synced_at: updates.synced_at ?? base.synced_at ?? new Date().toISOString(),
    })
    // T2: nghe được trả lời thì ghi lại. Mất trả lời thì để nguyên: máy chủ có thể đã nhận.
    if (!reply.error) await confirmWrite(id, sending.print, (reply.data as T).updated_at, at)
    else if (reply.error.code && !isSyncConflictError(reply.error)) await forgetWrite(id, sending)
    return { ...reply, sending }
  }

  let attempt = o.expected === null ? null : await write(row, o.expected)
  // V5: "giờ đã khác" có thể là câu trả lời cho lần Chrome TỰ gửi lại (kết nối đứt), còn lần đầu đã được nhận → lượt ghi nào bị từ chối cũng phải xem lại máy chủ.
  for (let round = 0; round < ROUNDS; round++) {
    if (attempt && !(attempt.error && isSyncConflictError(attempt.error) && (options.background || options.retryOnConflictWithServerState))) break
    const { data, error } = await supabase.from(table).select('*').eq('id', id).single()
    // H7: "không có hàng này" có thể chỉ là bị giấu. Hỏi không được thì ném luôn: chưa kết luận gì.
    if (error?.code === 'PGRST116' && (await mfaService.hidesRows())) throw new CodeNeededError()
    // Người dùng đang sửa: để nơi gọi biết là "đã bị xóa ở máy khác". Mạng rớt giữa chừng: chưa kết luận gì, thử lại sau.
    if (error && !(attempt && options.background && error.code === 'PGRST116')) throw error
    if (error) break
    const fresh = data as T
    const there = valuesOf(table, fresh)
    if (same(there, valuesOf(table, target(options.background ? row : fresh)))) {
      await confirmWrite(id, await printOf(there), fresh.updated_at, at)
      return acceptServerRow(fresh)
    }
    if (attempt) await forgetWrite(id, attempt.sending)
    // W2: thư mục được bảo mật ở nơi khác mà ở đây chưa biết → chữ đọc được không bao giờ ghi đè lên bản mã.
    const next = valuesOf(table, target(options.background ? row : fresh))
    if (there.some((v, i) => isFolderEnvelope(v) && typeof next[i] === 'string' && !isFolderEnvelope(next[i]))) {
      // Y5: ở đây đã chuyển ghi chú đi mà thư mục cũ của nó mới bị bảo mật → mở khóa thư mục nào cũng không gửi được nữa: hai nơi cùng sửa.
      const moved = options.background && table === 'notes' && (fresh as { folder_id?: unknown }).folder_id !== (row as { folder_id?: unknown }).folder_id
      throw moved ? new SyncConflictError() : new FolderSealedError()
    }
    if (options.background) {
      const book = await readWrites(id)
      const [theirs, mine] = [await printOf(there), await printOf(valuesOf(table, target(row)))]
      const own = book.find((w) => isOwn(w, theirs, fresh.updated_at))
      if (!own && book.some((w) => w.base && w.print === mine)) return acceptServerRow(fresh)
      if (own && new Date(own.at) > new Date(at)) {
        // T3: "gửi sau" chỉ tin được khi đồng hồ máy không bị chỉnh lùi từ lúc đó; không chắc mà bản kia thiếu chữ của mình thì cất lại.
        const clockWentBack = Math.max(own.sent, new Date(own.at).getTime()) > Date.now() + 1000
        if (clockWentBack && !coversRow(fresh, row)) throw new SyncConflictError()
        return acceptServerRow(fresh)
      }
      const current = book.filter((w) => !w.old)
      const known = !current.some((w) => w.got !== undefined) || current.some((w) => w.print === theirs)
      const harmless = own || (!attempt && coversRow(row, fresh)) || (known && (await o.harmless?.(fresh)))
      if (!harmless) throw new SyncConflictError()
      attempt = await write(row, fresh.updated_at)
    } else {
      await options.beforeOverwrite?.(fresh as unknown as Record<string, unknown>)
      attempt = await write(fresh, fresh.updated_at)
    }
  }
  if (!attempt) throw new SyncConflictError() // không tới được: chưa gửi lần nào thì ở trên đã ghi, đã nhận hoặc đã ném
  throwIfSyncConflict(attempt.error)
  if (attempt.error) throw attempt.error
  return acceptServerRow(attempt.data as T)
}

/** Ghi sổ thứ sắp tạo / sắp đẩy bằng đường không so giờ → sau này gặp lại nó trên máy chủ thì biết là của mình. */
export async function rememberRow(table: GuardedTable, row: { id: string; updated_at?: string }): Promise<string> {
  return (await rememberWrite(row.id, valuesOf(table, row), row.updated_at ?? new Date().toISOString())).print
}

/** H7: thêm hàng mà bị luật truy cập từ chối (42501) — có thể chỉ vì phiên này chưa nhập mã hai bước → báo đúng như vậy, để nơi gọi giữ trên máy rồi gửi sau. */
export async function insertRow<T>(table: string, row: { id?: string } & Record<string, unknown>): Promise<T> {
  try {
    return await insertOnce<T>(supabase, table, row)
  } catch (e) {
    if ((e as { code?: unknown } | null)?.code === '42501' && (await mfaService.hidesRows())) throw new CodeNeededError()
    throw e
  }
}

/** Tạo hàng mới trên máy chủ (id do máy này đặt). */
export async function createRow<T extends Row>(table: GuardedTable, row: { id?: string } & Record<string, unknown>): Promise<T> {
  const print = row.id && (await rememberRow(table, row as { id: string }))
  const made = await insertRow<T>(table, row)
  // Trùng id thì hàng trả về là bản đang có trên máy chủ, có thể đã được viết tiếp → chỉ xác nhận khi đúng là thứ vừa gửi.
  if (row.id && print && same(valuesOf(table, made), valuesOf(table, row))) await confirmWrite(row.id, print, made.updated_at, made.updated_at)
  return acceptServerRow(made)
}
