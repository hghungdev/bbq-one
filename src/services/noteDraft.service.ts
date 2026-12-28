import { BBQ_HELD_DRAFTS_KEY, BBQ_NOTE_DRAFT_SESSION_KEY } from '@/constants/storage'
import { isFolderEnvelope } from '@/utils/secureCrypto'
import { HELD_DRAFTS_LOCK, withWebLock } from '@/utils/webLock'

/**
 * QC1: nháp của mọi thứ chưa lưu xong trong khung soạn, mỗi thứ của mỗi cửa sổ một khóa riêng (không đè nháp của nhau):
 * - `body`: nội dung một phần · `title`: tên đang sửa · `new`: ghi chú chưa tạo xong (thư mục, tên, nội dung).
 * Thư mục bảo mật / tài khoản mã hóa: `title`, `base`, `content` là BẢN MÃ (NoteEditor mã hóa trước khi ghi).
 */
export interface NoteDraft {
  kind: 'body' | 'title' | 'new'
  noteId: string
  /** `body`, `new`. */
  bodyId?: string
  folderId?: string | null
  title?: string
  /** Tên / nội dung lúc bắt đầu sửa — còn y như vậy thì chắc chắn áp được. `body`: chỉ có khi giờ sửa không nói lên điều gì (thư mục vừa đổi khóa). */
  base?: string
  content?: string
  /** ISO — thời điểm keystroke cuối (client clock, ms). */
  at: string
  /**
   * N12: updated_at của body TẠI THỜI ĐIỂM gõ (timestamp server từ cache).
   * Baseline khớp = body chưa đổi từ lúc gõ → draft chắc chắn mới hơn, miễn nhiễm clock skew.
   */
  baselineUpdatedAt?: string
  /** Cửa sổ đã ghi nháp này. */
  owner?: string
  /** Tài khoản đang đăng nhập lúc gõ, '' = chưa đăng nhập. Phiên hết hạn thì nháp nằm chờ đúng người đó đăng nhập lại. */
  account?: string
}

let account = ''
export function setDraftAccount(id: string): void {
  account = id
}

const PREFIX = `${BBQ_NOTE_DRAFT_SESSION_KEY}:`
const LOCK_PREFIX = 'bbqone-note-editor:'

/** Mã của cửa sổ này. Giữ một Web Lock cùng tên suốt đời cửa sổ → cửa sổ khác biết nháp còn chủ, không áp chồng lên. */
export const DRAFT_OWNER = crypto.randomUUID()
let ownerLocked = false
function lockOwner(): void {
  if (ownerLocked || typeof navigator === 'undefined' || !navigator.locks) return
  ownerLocked = true
  void navigator.locks.request(LOCK_PREFIX + DRAFT_OWNER, () => new Promise<void>(() => {})).catch(() => {})
}

/** Không ghi `owner` = nháp của chính cửa sổ này. */
export type DraftRef = Pick<NoteDraft, 'kind' | 'noteId' | 'bodyId' | 'owner'>
function keyOf(d: DraftRef): string {
  return `${PREFIX}${d.kind}:${d.kind === 'body' ? d.bodyId : d.noteId}:${d.owner ?? DRAFT_OWNER}`
}

function isValidDraft(raw: unknown): raw is NoteDraft {
  if (typeof raw !== 'object' || raw === null) return false
  const d = raw as Record<string, unknown>
  const text = (v: unknown): boolean => typeof v === 'string'
  const id = (v: unknown): boolean => typeof v === 'string' && v.length > 0
  if (!id(d.noteId) || !id(d.at)) return false
  if (d.baselineUpdatedAt !== undefined && !text(d.baselineUpdatedAt)) return false
  if (d.kind === 'body') return id(d.bodyId) && text(d.content) && (d.base === undefined || text(d.base))
  if (d.kind === 'title') return text(d.title) && text(d.base)
  return d.kind === 'new' && id(d.bodyId) && id(d.folderId) && text(d.title) && text(d.content)
}

/** Ghi và xóa đi lần lượt: nháp còn đang mã hóa dở không được ghi SAU lệnh xóa của lượt lưu xong. */
let queue: Promise<void> = Promise.resolve()
function enqueue(step: () => Promise<void>): Promise<void> {
  queue = queue.then(step).catch(() => {
    /* best-effort */
  })
  return queue
}

/**
 * A3: nháp chờ mở khóa thư mục còn có thêm một bản trên đĩa (chrome.storage.session mất khi tắt Chrome). Chỉ nhận nháp mà mọi chữ đều là bản mã của khóa thư mục.
 */
async function heldDrafts(): Promise<Record<string, unknown>> {
  // Đọc đĩa hỏng thì vẫn còn bản trong chrome.storage.session.
  const raw: unknown = await (async () => (await chrome.storage.local.get(BBQ_HELD_DRAFTS_KEY))[BBQ_HELD_DRAFTS_KEY])().catch(() => null)
  return typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {}
}
/** `draft` null = gỡ. Không có gì để đổi thì không ghi. */
function setHeld(key: string, draft: NoteDraft | null): Promise<void> {
  return withWebLock(HELD_DRAFTS_LOCK, async () => {
    const { [key]: before, ...rest } = await heldDrafts()
    if (draft || before) await chrome.storage.local.set({ [BBQ_HELD_DRAFTS_KEY]: draft ? { ...rest, [key]: draft } : rest })
  })
}
/** A3: nháp của cửa sổ này đang chờ mở khóa thư mục. Khung soạn báo "lưu xong" (chữ đã được cất, chưa phải đã gửi) thì không được xóa nó. */
const awaitingUnlock = new Set<string>()
const allSealed = (d: NoteDraft): boolean => [d.title, d.base, d.content].every((v) => v === undefined || isFolderEnvelope(v))
const readAllDrafts = async (): Promise<Record<string, unknown>> => ({ ...(await heldDrafts()), ...(await chrome.storage.session.get(null)) })

/** `make` trả null = lúc này không được ghi (thư mục đang khóa). `held`: chữ chờ mở khóa. */
export function saveNoteDraft(make: NoteDraft | (() => Promise<NoteDraft | null>), held = false): Promise<void> {
  lockOwner()
  const put = async (d: NoteDraft): Promise<void> => {
    const mine = { ...d, owner: DRAFT_OWNER, account: d.account ?? account }
    if (held) awaitingUnlock.add(keyOf(mine))
    else awaitingUnlock.delete(keyOf(mine))
    await chrome.storage.session.set({ [keyOf(mine)]: mine })
    await setHeld(keyOf(mine), held && allSealed(mine) ? mine : null)
  }
  return enqueue(async () => {
    const draft = typeof make === 'function' ? await make() : make
    if (draft) await put(draft)
  })
}

/** `applied`: chữ của nháp đã vào ghi chú, hoặc người dùng chọn bỏ → xóa cả nháp đang chờ mở khóa. */
export function clearNoteDraft(draft: DraftRef, applied = false): Promise<void> {
  return enqueue(async () => {
    if (!applied && awaitingUnlock.has(keyOf(draft))) return
    awaitingUnlock.delete(keyOf(draft))
    await chrome.storage.session.remove(keyOf(draft))
    await setHeld(keyOf(draft), null)
  })
}

/**
 * Y4: thư mục vừa đổi khóa → nháp của nó (cửa sổ đã đóng, hoặc cửa sổ khác vừa phải khóa) cũng đổi theo. `redo` trả null = không phải của khóa cũ, để yên.
 */
export function resealDrafts(folderId: string, redo: (draft: NoteDraft) => Promise<NoteDraft | null>): Promise<void> {
  return enqueue(async () => {
    const mine = (d: unknown): d is NoteDraft => isValidDraft(d) && d.folderId === folderId && (!d.account || d.account === account)
    const onDisk = await heldDrafts()
    for (const [key, draft] of Object.entries(await readAllDrafts())) {
      if (!key.startsWith(PREFIX) || !mine(draft)) continue
      const next = await redo(draft).catch(() => null)
      if (!next) continue
      if (key in onDisk) await setHeld(key, next)
      const now = (await chrome.storage.session.get(key))[key] as NoteDraft | undefined
      if (now?.at === draft.at) await chrome.storage.session.set({ [key]: next }) // cửa sổ kia vừa ghi bản mới hơn thì lượt sau lo
    }
  })
}

const ofSomeoneElse = (d: unknown): boolean => isValidDraft(d) && !!d.account && d.account !== account

/** Dữ liệu vừa được thay toàn bộ (khôi phục từ file) → nháp cũ không còn chỗ áp. D5: nháp của tài khoản đã thoát thì ở lại, như phần chưa gửi của họ. */
export async function clearAllNoteDrafts(): Promise<void> {
  await withWebLock(HELD_DRAFTS_LOCK, async () => {
    await chrome.storage.local.set({ [BBQ_HELD_DRAFTS_KEY]: Object.fromEntries(Object.entries(await heldDrafts()).filter(([, d]) => ofSomeoneElse(d))) })
  })
  const all = await chrome.storage.session.get(null)
  await chrome.storage.session.remove(Object.keys(all).filter((k) => k.startsWith(PREFIX) && !ofSomeoneElse(all[k])))
}

/** M4: đăng xuất dọn sạch chrome.storage.session — trừ nháp của tài khoản khác (phiên hết hạn giữa chừng), chúng còn chờ người đó đăng nhập lại. */
export async function draftsOfOtherAccounts(): Promise<Record<string, unknown>> {
  const all = await chrome.storage.session.get(null)
  return Object.fromEntries(Object.entries(all).filter(([key, d]) => key.startsWith(PREFIX) && !!account && ofSomeoneElse(d)))
}

/**
 * Nháp áp được: của cửa sổ đã đóng, hoặc của chính cửa sổ này mà khung soạn không còn giữ (`stillHeld`). `new` trước, rồi theo giờ gõ.
 * `openWindowsToo`: chỉ để hỏi trước khi đăng xuất — kể cả của cửa sổ khác còn đang mở, trừ nháp chờ mở khóa thư mục đã có bản trên đĩa (đăng xuất không làm mất).
 */
export async function readNoteDrafts(stillHeld: (draft: NoteDraft) => boolean = () => false, openWindowsToo = false): Promise<NoteDraft[]> {
  try {
    await queue
    const all = await readAllDrafts()
    if (openWindowsToo) for (const key of Object.keys(await heldDrafts())) delete all[key]
    // Nháp lúc chưa đăng nhập đi theo dữ liệu máy (được nhận vào tài khoản đăng nhập đầu tiên).
    const drafts = Object.entries(all)
      .filter(([key, value]) => key.startsWith(PREFIX) && isValidDraft(value))
      .map(([, value]) => value as NoteDraft)
      .filter((d) => !d.account || d.account === account)
    if (drafts.length === 0) return []
    const locks = typeof navigator !== 'undefined' && navigator.locks ? await navigator.locks.query() : null
    const alive = new Set((locks?.held ?? []).map((l) => l.name))
    const order = (d: NoteDraft): string => `${d.kind === 'new' ? 0 : 1}${d.at}`
    return drafts
      .filter((d) => (d.owner === DRAFT_OWNER ? !stillHeld(d) : openWindowsToo || !alive.has(LOCK_PREFIX + d.owner)))
      .sort((a, b) => (order(a) < order(b) ? -1 : 1))
  } catch {
    return []
  }
}

/**
 * Chỉ áp draft khi body đích còn tồn tại VÀ draft mới hơn bản trong cache.
 * So sánh ms qua Date là đủ (draft.at và updated_at local đều ms; updated_at server µs
 * chỉ chênh dưới-ms — draft thật sự mới hơn thì luôn cách xa hơn thế).
 */
export function shouldApplyDraft(
  draft: Pick<NoteDraft, 'bodyId' | 'at' | 'baselineUpdatedAt'>,
  body: { id: string; updated_at: string } | null | undefined,
): boolean {
  if (!body || body.id !== draft.bodyId) return false
  // N12: body chưa đổi từ lúc gõ draft → draft là bản mới nhất, bất kể đồng hồ client lệch bao nhiêu.
  if (draft.baselineUpdatedAt && draft.baselineUpdatedAt === body.updated_at) return true
  // Body đã đổi (save khác / máy khác thắng) → heuristic thời gian như cũ.
  return new Date(draft.at).getTime() > new Date(body.updated_at).getTime()
}
