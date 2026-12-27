import { BBQ_NOTE_DRAFT_SESSION_KEY } from '@/constants/storage'

/**
 * QC1: nháp của mọi thứ chưa lưu xong trong khung soạn, mỗi thứ một khóa riêng (sửa hai ghi chú liên tiếp không đè nháp của nhau):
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
  /** `title`: tên lúc bắt đầu sửa — còn y như vậy thì chắc chắn áp được. */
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

export type DraftRef = Pick<NoteDraft, 'kind' | 'noteId' | 'bodyId'>
function keyOf(d: DraftRef): string {
  return `${PREFIX}${d.kind}:${d.kind === 'body' ? d.bodyId : d.noteId}`
}

function isValidDraft(raw: unknown): raw is NoteDraft {
  if (typeof raw !== 'object' || raw === null) return false
  const d = raw as Record<string, unknown>
  const text = (v: unknown): boolean => typeof v === 'string'
  const id = (v: unknown): boolean => typeof v === 'string' && v.length > 0
  if (!id(d.noteId) || !id(d.at)) return false
  if (d.baselineUpdatedAt !== undefined && !text(d.baselineUpdatedAt)) return false
  if (d.kind === 'body') return id(d.bodyId) && text(d.content)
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

/** `make` trả null = lúc này không được ghi (thư mục đang khóa). */
export function saveNoteDraft(make: NoteDraft | (() => Promise<NoteDraft | null>)): Promise<void> {
  lockOwner()
  const put = (d: NoteDraft): Promise<void> => chrome.storage.session.set({ [keyOf(d)]: { ...d, owner: DRAFT_OWNER, account: d.account ?? account } })
  return enqueue(async () => {
    const draft = typeof make === 'function' ? await make() : make
    if (draft) await put(draft)
  })
}

export function clearNoteDraft(draft: DraftRef): Promise<void> {
  return enqueue(() => chrome.storage.session.remove(keyOf(draft)))
}

/** Dữ liệu vừa được thay toàn bộ (khôi phục từ file) → mọi nháp cũ không còn chỗ áp. */
export async function clearAllNoteDrafts(): Promise<void> {
  const all = await chrome.storage.session.get(null)
  await chrome.storage.session.remove(Object.keys(all).filter((k) => k.startsWith(PREFIX)))
}

/** Nháp áp được: của cửa sổ đã đóng, hoặc của chính cửa sổ này mà khung soạn không còn giữ (`stillHeld`). `new` trước, rồi theo giờ gõ. */
export async function readNoteDrafts(stillHeld: (draft: NoteDraft) => boolean = () => false): Promise<NoteDraft[]> {
  try {
    await queue
    const all = await chrome.storage.session.get(null)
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
      .filter((d) => (d.owner === DRAFT_OWNER ? !stillHeld(d) : !alive.has(LOCK_PREFIX + d.owner)))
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
