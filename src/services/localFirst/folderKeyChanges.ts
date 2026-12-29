import { BBQ_FOLDER_KEY_CHANGES_KEY, FOLDERS_CACHE_KEY, NOTE_BODIES_CACHE_KEY, NOTES_CACHE_KEY } from '@/constants/storage'
import { mfaService } from '@/services/mfa.service'
import { CodeNeededError } from '@/utils/syncConflict'
import { supabase } from '@/services/supabase'
import type { RekeyPayload } from '@/services/secureRekey.service'
import type { Folder } from '@/types'
import { LOCAL_STORAGE_KEYS } from '@/types/localFirst'
import { isEncryptedEnvelope } from '@/utils/secureCrypto'
import { fetchAllRows } from '@/utils/supabaseFetchAll'
import { backupsWith, nextLocalUpdatedAt } from '@/utils/syncConflict'
import { CONFLICT_BACKUPS_LOCK, NOTES_CACHE_LOCK, withWebLock } from '@/utils/webLock'

/**
 * W1–W3 — sổ các lần đổi khóa thư mục đã gửi mà chưa nghe trả lời. Máy chủ chỉ đổi khóa cho ghi chú nó đang có; ghi chú (hay lần sửa) chưa gửi thì máy này phải
 * tự đổi. Popup đóng trước khi nghe trả lời thì không còn ai làm việc đó: bản cũ được gửi lên dạng đọc được, hoặc bằng khóa đã bỏ (mất hẳn). Vì vậy bản mã mới
 * của chúng được ghi vào sổ TRƯỚC khi gọi máy chủ; lần tải thư mục hoặc lần gửi kế tiếp hỏi máy chủ đang giữ khóa nào rồi mới dùng.
 * Trong sổ chỉ có bản mã. Đổi tài khoản thì sổ ở lại, ghi tên chủ.
 */
type Change = Omit<RekeyPayload, 'unsent'> & { unsent: Record<string, string>; owner: string; at: number }
export type SecureFolderRow = Pick<Folder, 'id' | 'secure_salt'>

/** Quá chừng này mà máy chủ vẫn giữ khóa cũ = nó không nhận lần đổi đó. */
export const GIVE_UP_MS = 120_000

type Row = { id: string; updated_at: string; synced_at?: string | null } & Record<string, unknown>

async function readChanges(): Promise<Change[]> {
  const raw: unknown = (await chrome.storage.local.get(BBQ_FOLDER_KEY_CHANGES_KEY))[BBQ_FOLDER_KEY_CHANGES_KEY]
  return Array.isArray(raw) ? (raw as Change[]) : []
}

/** Các kho trên máy sau khi đổi sang khóa của `changes`: thư mục + ghi chú chưa gửi, ở cả kho chờ gửi lẫn cache. */
async function withNewKey(changes: readonly Change[]): Promise<Record<string, Row[]>> {
  if (changes.length === 0) return {}
  const waiting = [LOCAL_STORAGE_KEYS.folders, LOCAL_STORAGE_KEYS.notes, LOCAL_STORAGE_KEYS.noteBodies]
  const cache = [FOLDERS_CACHE_KEY, NOTES_CACHE_KEY, NOTE_BODIES_CACHE_KEY]
  const stored = await chrome.storage.local.get([...waiting, ...cache])
  const next: Record<string, Row[]> = Object.fromEntries([...waiting, ...cache].filter((k) => Array.isArray(stored[k])).map((k) => [k, stored[k] as Row[]]))
  for (const c of changes) {
    // Kho đã mang khóa này (người dùng có thể đã mở khóa và viết tiếp) → hàng nào sửa sau lúc đổi khóa thì để nguyên.
    const known = next[FOLDERS_CACHE_KEY]?.some((f) => f.id === c.folderId && f.secure_salt === c.secure.salt) ?? false
    const keep = (row: Row, field: string): boolean => {
      const later = c.unsent[row.id] !== undefined && new Date(row.updated_at) > new Date(c.unsent[row.id])
      return later && (known || c.expectedSalt === null || !isEncryptedEnvelope(String(row[field] ?? '')))
    }
    const folder = { is_secure: true, secure_salt: c.secure.salt, pbkdf2_iterations: c.secure.iterations, secure_verifier_enc: c.secure.verifier }
    const sealed: [number, string, Map<string, object>][] = [
      [1, 'title', new Map(c.notes.map(({ id, title }) => [id, { title }]))],
      [2, 'content', new Map(c.bodies.map(({ id, label, content }) => [id, { label, content }]))],
    ]
    for (const [keys, cached] of [[waiting, false], [cache, true]] as const) {
      if (next[keys[0]]) next[keys[0]] = next[keys[0]].map((f) => (f.id === c.folderId ? { ...f, ...folder } : f))
      for (const [i, field, text] of sealed) {
        next[keys[i]] = (next[keys[i]] ?? []).map((row) => {
          const to = text.get(row.id)
          // Hàng đã gửi rồi thì cache chờ bản của máy chủ. Hàng chưa gửi: giờ mới hơn → cửa sổ khác còn giữ bản cũ trong RAM không ghi đè lại.
          if (!to || keep(row, field) || (cached && c.unsent[row.id] === undefined)) return row
          return { ...row, ...to, ...(cached ? { updated_at: nextLocalUpdatedAt(row) } : {}) }
        })
      }
    }
  }
  for (const k of [...waiting, ...cache]) if (!Array.isArray(stored[k])) delete next[k]
  return next
}

/** Đổi kho theo sổ. Y4: bản cất trong hộp xung đột đi chung một lần ghi. */
function withStores<T>(fn: (stores: (changes: readonly Change[]) => Promise<Record<string, unknown[]>>) => Promise<T>): Promise<T> {
  const stores = async (changes: readonly Change[]): Promise<Record<string, unknown[]>> => ({ ...(await withNewKey(changes)), ...(await backupsWith(Object.assign({}, ...changes.map((c) => c.copies)))) })
  return withWebLock(NOTES_CACHE_LOCK, () => withWebLock(CONFLICT_BACKUPS_LOCK, () => fn(stores)))
}

/** Ghi vào sổ trước khi gọi máy chủ — chỉ những hàng chưa gửi. */
export async function noteKeyChange(owner: string, p: RekeyPayload): Promise<void> {
  const unsent = p.unsent ?? {}
  const waits = (r: { id: string }): boolean => unsent[r.id] !== undefined
  const change: Change = { ...p, unsent, notes: p.notes.filter(waits), bodies: p.bodies.filter(waits), owner, at: Date.now() }
  await withWebLock(NOTES_CACHE_LOCK, async () => chrome.storage.local.set({ [BBQ_FOLDER_KEY_CHANGES_KEY]: [...(await readChanges()), change] }))
}

/** Máy chủ đã đổi khóa: đổi mọi kho trên máy và xóa sổ trong MỘT lần ghi. */
export async function keyChangeDone(owner: string, p: RekeyPayload): Promise<void> {
  await withStores(async (stores) => {
    const left = (await readChanges()).filter((c) => c.owner !== owner || c.folderId !== p.folderId)
    await chrome.storage.local.set({ ...(await stores([{ ...p, unsent: p.unsent ?? {}, owner, at: Date.now() }])), [BBQ_FOLDER_KEY_CHANGES_KEY]: left })
  })
}

/**
 * Y3: lần đổi khóa chưa ngã ngũ mà người dùng viết tiếp → bản mã mới trong sổ phải theo kịp, không thì lúc ngã ngũ chữ mới bị bản cũ hơn thay. `rows` đã mang khóa mới.
 * Trả false = sổ không còn lần đổi này. Gọi khi đang giữ NOTES_CACHE_LOCK.
 */
export async function amendKeyChange(salt: string, rows: Pick<Change, 'notes' | 'bodies' | 'unsent'>): Promise<boolean> {
  const all = await readChanges()
  const mine = all.find((c) => c.secure.salt === salt)
  if (!mine) return false
  const join = <T extends { id: string }>(before: T[], now: T[]): T[] => [...before.filter((r) => !now.some((x) => x.id === r.id)), ...now]
  const next: Change = { ...mine, notes: join(mine.notes, rows.notes), bodies: join(mine.bodies, rows.bodies), unsent: { ...mine.unsent, ...rows.unsent } }
  await chrome.storage.local.set({ [BBQ_FOLDER_KEY_CHANGES_KEY]: all.map((c) => (c === mine ? next : c)) })
  return true
}

/** Máy chủ nói rõ là không nhận. */
export async function keyChangeRefused(owner: string, p: RekeyPayload): Promise<void> {
  await withWebLock(NOTES_CACHE_LOCK, async () =>
    chrome.storage.local.set({ [BBQ_FOLDER_KEY_CHANGES_KEY]: (await readChanges()).filter((c) => c.owner !== owner || c.secure.salt !== p.secure.salt) }),
  )
}

/**
 * Đối chiếu sổ với danh sách thư mục máy chủ vừa trả về: lần đổi nào đã được nhận thì áp nốt vào các kho trên máy. Trả về những thư mục chưa ngã ngũ (vừa gửi, máy
 * chủ có thể nhận muộn) — khoan gửi ghi chú của chúng.
 */
export async function settleKeyChanges(owner: string, onServer: readonly SecureFolderRow[]): Promise<ReadonlySet<string>> {
  if ((await readChanges()).length === 0) return new Set()
  return withStores(async (stores) => {
    const all = await readChanges()
    const saltThere = new Map(onServer.map((f) => [f.id, f.secure_salt]))
    const mine = all.filter((c) => c.owner === owner)
    const done = mine.filter((c) => saltThere.get(c.folderId) === c.secure.salt)
    const settled = new Set(done.map((c) => c.folderId))
    const open = mine.filter((c) => !settled.has(c.folderId) && Math.abs(Date.now() - c.at) < GIVE_UP_MS)
    if (open.length < mine.length) {
      await chrome.storage.local.set({ ...(await stores(done)), [BBQ_FOLDER_KEY_CHANGES_KEY]: all.filter((c) => c.owner !== owner || open.includes(c)) })
    }
    return new Set(open.map((c) => c.folderId))
  })
}

/** Thư mục bảo mật mà máy chủ đang có. Hỏi trước khi gửi ghi chú: danh sách trên máy có thể cũ (vừa bật ở cửa sổ / máy khác, hoặc popup đóng trước khi nghe trả lời). */
export async function secureFoldersOnServer(): Promise<SecureFolderRow[]> {
  const rows = await fetchAllRows<SecureFolderRow>(() => supabase.from('folders').select('id, secure_salt').eq('is_secure', true).order('id'))
  if (rows.length === 0 && (await mfaService.hidesRows())) throw new CodeNeededError() // H7: không phải "không có thư mục bảo mật nào"
  return rows
}

/** Còn nợ trong sổ thì hỏi máy chủ rồi giải quyết. */
export async function settlePendingKeyChanges(owner: string): Promise<ReadonlySet<string>> {
  return (await readChanges()).length === 0 ? new Set() : settleKeyChanges(owner, await secureFoldersOnServer())
}
