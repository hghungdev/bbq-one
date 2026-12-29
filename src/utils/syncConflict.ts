/** Supabase RPC optimistic lock (migration 014) — client helpers. */
import type { SupabaseClient } from '@supabase/supabase-js'
import { BBQ_AUTH_LOGGED_IN_KEY, BBQ_DATA_OWNER_USER_ID_KEY } from '@/constants/storage'
import { storeOpenedFor } from '@/services/localFirst/foreignStash'
import { textCovers } from '@/utils/text'
import { CONFLICT_BACKUPS_LOCK, withWebLock } from '@/utils/webLock'

export const C9_OPTIMISTIC_RPC_ENABLED = true

export class SyncConflictError extends Error {
  constructor(message = 'BBQ_CONFLICT') {
    super(message)
    this.name = 'SyncConflictError'
  }
}

/** W2: bản trên máy chủ thuộc thư mục bảo mật mà cửa sổ này không giữ đúng khóa → không được ghi đè lên nó; chữ ở đây giữ lại trên máy. */
export class FolderSealedError extends Error {
  constructor() {
    super('Folder was secured or its passphrase changed elsewhere')
    this.name = 'FolderSealedError'
  }
}

export function isSyncConflictError(error: unknown): boolean {
  if (error instanceof SyncConflictError) return true
  if (typeof error === 'object' && error !== null) {
    const e = error as { code?: string; message?: string; details?: string }
    if (e.code === 'P0001') return true
    const msg = `${e.message ?? ''} ${e.details ?? ''}`
    if (msg.includes('BBQ_CONFLICT')) return true
  }
  return false
}

/**
 * N8: thêm hàng với id do máy này đặt sẵn. Máy chủ báo trùng id = lượt gửi trước đã tới nơi mà mất phản hồi (Chrome tự gửi lại, người dùng thử lại) →
 * chính là hàng đó, không phải lỗi. Nhờ vậy gửi lại bao nhiêu lần cũng chỉ có một bản.
 */
export async function insertOnce<T>(client: SupabaseClient, table: string, row: { id?: string } & Record<string, unknown>): Promise<T> {
  const { data, error } = await client.from(table).insert(row).select().single()
  if (error?.code === '23505' && row.id) {
    const { data: mine } = await client.from(table).select('*').eq('id', row.id).maybeSingle()
    if (mine) return mine as T
  }
  if (error) throw error
  return data as T
}

/** PostgREST .single() trên row không tồn tại — note/body đã bị xóa trên server (máy khác). */
export function isRowMissingOnServerError(e: unknown): boolean {
  const code = (e as { code?: string } | null)?.code
  if (code === 'PGRST116') return true
  const msg = e instanceof Error ? e.message : typeof e === 'string' ? e : ''
  return /0 rows|no rows|multiple \(or no\) rows/i.test(msg)
}

export type ServerVersionRow = {
  updated_at: string
  synced_at?: string | null
}

/**
 * Chuẩn hóa row nhận từ server: synced_at := updated_at (string NGUYÊN VĂN từ PostgREST).
 * Đây là nguồn duy nhất của baseline optimistic-lock. KHÔNG đi qua new Date() (mất microsecond).
 * CHỈ áp cho nhánh authenticated — row local-mode giữ synced_at null.
 */
export function acceptServerRow<T extends { updated_at: string; synced_at?: string | null }>(
  row: T,
): T {
  return { ...row, synced_at: row.updated_at }
}

/**
 * Baseline cho bbq_update_*_if_current: sau chuẩn hóa acceptServerRow, synced_at LUÔN là
 * server updated_at last-seen — dùng thẳng cho cả row sạch lẫn dirty.
 * null → chưa từng có bản server (local-mode / chưa push) → plain update, không guard.
 */
export function expectedServerUpdatedAt(row: ServerVersionRow): string | null {
  return row.synced_at ?? null
}

/**
 * Timestamp cho edit offline: luôn LỚN HƠN updated_at/synced_at hiện có ít nhất 1ms —
 * client clock chậm hơn server không làm edit trông "sạch" (mất push).
 */
export function nextLocalUpdatedAt(row: { updated_at: string; synced_at?: string | null }): string {
  const floor =
    Math.max(
      new Date(row.updated_at).getTime(),
      row.synced_at ? new Date(row.synced_at).getTime() : 0,
    ) + 1
  return new Date(Math.max(Date.now(), floor)).toISOString()
}

export const BBQ_CONFLICT_BACKUPS_KEY = 'bbqone_conflict_backups'
/** A1b: mỗi tài khoản. Bản bị đẩy ra là mất hẳn → chỉ để chặn kho phình vô hạn. */
const CONFLICT_BACKUPS_MAX = 500

export type ConflictBackupKind = 'note' | 'note_body' | 'calendar'

export interface ConflictBackupEntry {
  id: string
  kind: ConflictBackupKind
  /** Bản bị thay thế, nguyên trạng tại thời điểm đó. */
  row: Record<string, unknown>
  at: string
  /** Q3: `mine` = bản sửa của máy này thua bản máy chủ; `theirs` = bản ở nơi khác bị máy này ghi đè. */
  lost?: 'mine' | 'theirs'
  /** N4: id tài khoản, '' = lúc chưa đăng nhập. Bản cất từ ≤ 2.5.0 không có → coi như của tài khoản đang đăng nhập. */
  owner?: string
}

async function dataOwner(): Promise<string> {
  const r = await chrome.storage.local.get(BBQ_DATA_OWNER_USER_ID_KEY)
  return String(r[BBQ_DATA_OWNER_USER_ID_KEY] ?? '')
}
async function currentOwner(): Promise<string> {
  const here = storeOpenedFor()
  if (here) return here // D3: cửa sổ khác vừa đăng xuất (cờ đã tắt) mà ở đây còn đang lưu nốt: bản cất vẫn là của người này
  const r = await chrome.storage.local.get(BBQ_AUTH_LOGGED_IN_KEY)
  return r[BBQ_AUTH_LOGGED_IN_KEY] ? dataOwner() : ''
}

function normalizeBackupEntry(raw: unknown): ConflictBackupEntry | null {
  if (typeof raw !== 'object' || raw === null) return null
  const e = raw as { id?: unknown; kind?: unknown; row?: unknown; at?: unknown; lost?: unknown; owner?: unknown }
  if (typeof e.kind !== 'string' || typeof e.row !== 'object' || e.row === null) return null
  return {
    id: typeof e.id === 'string' && e.id
      ? e.id
      : `${e.kind}:${(e.row as { id?: unknown }).id ?? '?'}:${e.at ?? ''}`,
    kind: e.kind as ConflictBackupKind,
    row: e.row as Record<string, unknown>,
    at: typeof e.at === 'string' ? e.at : '',
    ...(e.lost === 'mine' || e.lost === 'theirs' ? { lost: e.lost } : {}),
    ...(typeof e.owner === 'string' ? { owner: e.owner } : {}),
  }
}

/**
 * Chỉ bản của người đang dùng — bản của tài khoản khác nằm yên, không hiện. `viewer`: id tài khoản đang đăng nhập ('' = không đăng nhập); bỏ trống
 * thì suy từ cờ đã lưu. Nơi có phiên thật phải truyền vào: ngay sau khi đổi tài khoản, chủ dữ liệu ghi trên máy vẫn còn là người trước.
 */
export async function listConflictBackups(viewer?: string): Promise<ConflictBackupEntry[]> {
  const list = await readAllConflictBackups()
  if (list.length === 0) return []
  const who = viewer ?? (await currentOwner().catch(() => ''))
  const legacyOwner = await dataOwner().catch(() => '')
  return list.filter((e) => (e.owner ?? (legacyOwner || null)) === who)
}

/** Đổi tài khoản trên cùng máy: bản cất từ ≤ 2.5.0 chưa ghi chủ → ghi tên chủ cũ, người mới không thấy. */
export async function claimConflictBackups(owner: string): Promise<void> {
  await withWebLock(CONFLICT_BACKUPS_LOCK, async () => {
    const list = await readAllConflictBackups()
    if (list.some((e) => e.owner === undefined)) {
      await chrome.storage.local.set({ [BBQ_CONFLICT_BACKUPS_KEY]: list.map((e) => ({ ...e, owner: e.owner ?? owner })) })
    }
  })
}

/** Tên giả cho bản cất đi cùng phần cũ chưa rõ của ai: không khớp người xem nào nên không hiện ra (localFirst/oldStore.service.ts). */
export const OLD_ROWS_OWNER = '?'
export async function renameConflictOwner(from: string, to: string): Promise<void> {
  await withWebLock(CONFLICT_BACKUPS_LOCK, async () => {
    const list = await readAllConflictBackups()
    if (list.some((e) => e.owner === from)) await chrome.storage.local.set({ [BBQ_CONFLICT_BACKUPS_KEY]: list.map((e) => (e.owner === from ? { ...e, owner: to } : e)) })
  })
}

async function readAllConflictBackups(): Promise<ConflictBackupEntry[]> {
  try {
    const chunk = await chrome.storage.local.get(BBQ_CONFLICT_BACKUPS_KEY)
    const raw = chunk[BBQ_CONFLICT_BACKUPS_KEY]
    if (!Array.isArray(raw)) return []
    return raw
      .map(normalizeBackupEntry)
      .filter((e): e is ConflictBackupEntry => e !== null)
  } catch {
    return []
  }
}

/** Y4: các bản cất sau khi thay `fields` (id bản cất → trường mới) — để nơi đổi khóa thư mục ghi chung MỘT lần với các kho khác. Gọi khi đang giữ CONFLICT_BACKUPS_LOCK. */
export async function backupsWith(fields: Readonly<Record<string, Record<string, string>>> = {}): Promise<Record<string, ConflictBackupEntry[]>> {
  if (Object.keys(fields).length === 0) return {}
  return { [BBQ_CONFLICT_BACKUPS_KEY]: (await readAllConflictBackups()).map((e) => (fields[e.id] ? { ...e, row: { ...e.row, ...fields[e.id] } } : e)) }
}

export async function removeConflictBackup(id: string): Promise<void> {
  try {
    await withWebLock(CONFLICT_BACKUPS_LOCK, async () => {
      const list = await readAllConflictBackups()
      const next = list.filter((e) => e.id !== id)
      if (next.length === 0) {
        await chrome.storage.local.remove(BBQ_CONFLICT_BACKUPS_KEY)
        return
      }
      await chrome.storage.local.set({ [BBQ_CONFLICT_BACKUPS_KEY]: next })
    })
  } catch {
    /* best-effort */
  }
}

/** Mọi chữ của `old` đều còn trong `next`. */
const TEXT_FIELDS = ['title', 'label', 'content', 'description']
export function coversRow(next: object, old: object): boolean {
  const text = (row: object, f: string): string => String((row as Record<string, unknown>)[f] ?? '')
  return TEXT_FIELDS.every((f) => textCovers(text(next, f), text(old, f)))
}

/** Bản bị thay thế (thua bản máy chủ khi đồng bộ nền, hoặc bản nơi khác bị ghi đè) — giữ lại để không mất dữ liệu im lặng. */
export async function stashConflictBackup(kind: ConflictBackupKind, row: unknown, lost: 'mine' | 'theirs' = 'mine', owner?: string): Promise<void> {
  try {
    await withWebLock(CONFLICT_BACKUPS_LOCK, async () => {
      const list = await readAllConflictBackups()
      const next = row as Record<string, unknown>
      // R1: bản cất trước của cùng hàng chỉ được bỏ khi bản mới chứa trọn chữ của nó — xung đột lần hai không được xóa chữ của lần đầu.
      const deduped = list.filter((e) => !(e.kind === kind && e.row.id === next.id && (e.lost ?? 'mine') === lost && coversRow(next, e.row)))
      const who = owner ?? (await currentOwner())
      deduped.unshift({
        id: crypto.randomUUID(),
        kind,
        row: next,
        at: new Date().toISOString(),
        lost,
        owner: who,
      })
      let room = CONFLICT_BACKUPS_MAX
      await chrome.storage.local.set({
        [BBQ_CONFLICT_BACKUPS_KEY]: deduped.filter((e) => e.owner !== who || room-- > 0),
      })
    })
  } catch {
    /* best-effort */
  }
}

export type OptimisticUpdateOptions = {
  /** Local row — dùng merge field + derive expected baseline. */
  row?: ServerVersionRow
  /** Override baseline (hiếm khi cần). */
  expectedServerUpdatedAt?: string
  /** UI edit trực tiếp: conflict → refetch server row, retry 1 lần với baseline mới (user intent thắng). */
  retryOnConflictWithServerState?: boolean
  /** Q3: bản trên máy chủ (hoặc kho máy) khác bản mình biết và sắp bị ghi đè — nơi gọi cất lại nếu cần. */
  beforeOverwrite?: (fresh: Record<string, unknown>) => Promise<void>
  /** R1: đồng bộ nền — chỉ ghi đè bản trên máy chủ khi bản đó do chính máy này gửi (hoặc giờ đổi vì lý do vô hại); xem guardedUpdate. */
  background?: boolean
}

/** Q3, chưa đăng nhập: hàng trong kho máy đã bị cửa sổ khác sửa sau lần mình đọc → báo trước khi ghi đè. */
export function keepOther(options?: OptimisticUpdateOptions): ((current: { updated_at: string }) => Promise<void>) | undefined {
  const { row, beforeOverwrite } = options ?? {}
  if (!row || !beforeOverwrite) return undefined
  return async (current) => {
    if (current.updated_at !== row.updated_at) await beforeOverwrite(current as unknown as Record<string, unknown>)
  }
}

export function resolveExpectedServerUpdatedAt(
  options?: OptimisticUpdateOptions,
): string | null {
  if (!C9_OPTIMISTIC_RPC_ENABLED) return null
  if (!options) return null
  if (options.expectedServerUpdatedAt) return options.expectedServerUpdatedAt
  if (options.row) return expectedServerUpdatedAt(options.row)
  return null
}

export function throwIfSyncConflict(error: { code?: string; message?: string } | null): void {
  if (error && isSyncConflictError(error)) {
    throw new SyncConflictError(error.message)
  }
}
