import { BBQ_BOOKMARK_RESTORE_KEY } from '@/constants/storage'
import { bookmarksService } from '@/services/bookmarks.service'
import type { BookmarkNode } from '@/types/bookmark'
import { buildBookmarkBackupLabel } from '@/utils/bookmarkBackupLabel'
import { hashBookmarkTree } from '@/utils/bookmarkFingerprint'
import { bookmarkRootKind, countBookmarkNodes, countBookmarkUrls, unwrapBookmarkRoot } from '@/utils/bookmarkTree'
import { toStorable } from '@/utils/cacheWrite'
import { filterUnsafeBookmarks } from '@/utils/safeUrl'
import { BOOKMARK_WRITE_LOCK, withWebLock } from '@/utils/webLock'

/**
 * B1–B3: khôi phục bookmark không mất gì. Chạy ở service worker (đóng popup vẫn chạy tiếp):
 *   1. sao lưu cây hiện tại — lỗi thì dừng, chưa đụng gì;
 *   2. thêm mọi mục mới vào MỘT thư mục tạm — lỗi thì xóa thư mục đó, cây cũ còn nguyên;
 *   3. dời mục mới ra thư mục gốc cùng loại, rồi mới gỡ mục cũ.
 * Nhật ký ở chrome.storage.local ghi trước mỗi bước: worker bị tắt ở bước 1–2 → lần chạy sau hoàn lại; ở bước 3 → làm nốt.
 */

export type BookmarkRestoreFailure = 'busy' | 'empty' | 'backup-failed' | 'failed' | 'interrupted'
export type BookmarkRestoreResult =
  | {
      ok: true
      restored: number
      /** Mục cũ bị sửa trong lúc khôi phục (chưa có trong bản sao lưu) — giữ lại, không gỡ. */
      kept: number
      safetyLabel: string | null
    }
  | { ok: false; reason: BookmarkRestoreFailure }

interface FreshNode {
  id: string
  title: string
  url?: string
  /** Thư mục gốc sẽ dời tới. */
  targetId: string
}

interface RestoreJournal {
  phase: 'adding' | 'swapping'
  /** Tên thư mục tạm — có mã ngẫu nhiên nên tìm lại được kể cả khi worker chết trước lúc ghi id. */
  holder: string
  restored: number
  /** Tổng số nút phải có sau khi thêm. */
  total: number
  safetyLabel: string | null
  fresh: FreshNode[]
  old: Array<{ id: string; shape: string }>
}

type RestoreState = RestoreJournal | { phase: 'done'; result: BookmarkRestoreResult }

async function readState(): Promise<RestoreState | null> {
  const raw = (await chrome.storage.local.get(BBQ_BOOKMARK_RESTORE_KEY))[BBQ_BOOKMARK_RESTORE_KEY] as
    | RestoreState
    | undefined
  return raw && ['adding', 'swapping', 'done'].includes(raw.phase) ? raw : null
}

async function writeState(state: RestoreState): Promise<void> {
  await chrome.storage.local.set({ [BBQ_BOOKMARK_RESTORE_KEY]: state })
}

// ── Cây ──────────────────────────────────────────────────────────────────────────────────────────────────────────

async function liveRoots(): Promise<BookmarkNode[]> {
  return unwrapBookmarkRoot(await bookmarksService.getFromBrowser())
}

const editable = (roots: BookmarkNode[]): BookmarkNode[] => roots.filter((r) => bookmarkRootKind(r) !== 'managed')

/** Nơi nhận mục không có thư mục gốc tương ứng: "Dấu trang khác". */
function fallbackRoot(roots: BookmarkNode[]): BookmarkNode {
  const own = editable(roots)
  const root = own.find((r) => bookmarkRootKind(r) === 'other') ?? own[0]
  if (!root) throw new Error('No editable bookmark folder')
  return root
}

/** Mục của bản sao lưu → id thư mục gốc sẽ nhận, ghép theo LOẠI (không theo thứ tự). */
export function planRestore(backupRoots: BookmarkNode[], live: BookmarkNode[]): Map<string, BookmarkNode[]> {
  const plan = new Map<string, BookmarkNode[]>()
  const add = (id: string, nodes: BookmarkNode[]): void => {
    plan.set(id, [...(plan.get(id) ?? []), ...nodes])
  }
  const fallbackId = fallbackRoot(live).id
  for (const root of backupRoots) {
    if (root.url !== undefined) {
      add(fallbackId, [root])
      continue
    }
    const children = root.children ?? []
    if (children.length === 0) continue
    const kind = bookmarkRootKind(root)
    const same = kind ? live.filter((r) => bookmarkRootKind(r) === kind) : []
    if (kind === 'managed' && same.length > 0) continue // quản trị viên vẫn đang đặt sẵn
    // Chrome mới có thể có hai thư mục cùng loại (ở máy + theo tài khoản) → ưu tiên đúng bên.
    const target = same.find((r) => !!r.syncing === !!root.syncing) ?? same[0]
    if (target) add(target.id, children)
    // Chrome ẩn thư mục Mobile khi trống và không cho tạo gì trong đó → đặt vào "Dấu trang khác".
    else add(fallbackId, [{ id: '', title: root.title || 'Mobile bookmarks', children }])
  }
  return plan
}

/** Dấu của một mục: tên + link + thứ tự (bỏ id, ngày mở) — khác đi nghĩa là đã bị sửa. */
function shapeOf(node: BookmarkNode): Promise<string> {
  const bare = (n: BookmarkNode): BookmarkNode => ({ id: '', title: n.title, url: n.url, children: n.children?.map(bare) })
  return hashBookmarkTree([bare(node)])
}

function indexById(nodes: BookmarkNode[], into = new Map<string, BookmarkNode>()): Map<string, BookmarkNode> {
  for (const n of nodes) {
    into.set(n.id, n)
    if (n.children) indexById(n.children, into)
  }
  return into
}

async function createNode(parentId: string, node: BookmarkNode): Promise<chrome.bookmarks.BookmarkTreeNode> {
  if (node.url !== undefined) return chrome.bookmarks.create({ parentId, title: node.title, url: node.url })
  const folder = await chrome.bookmarks.create({ parentId, title: node.title })
  for (const child of node.children ?? []) await createNode(folder.id, child)
  return folder
}

async function findHolder(title: string): Promise<string | null> {
  const hits = await chrome.bookmarks.search({ title })
  return hits.find((n) => n.url === undefined)?.id ?? null
}

// ── Các bước ─────────────────────────────────────────────────────────────────────────────────────────────────────

const isFresh = (f: FreshNode, n: BookmarkNode | undefined): n is BookmarkNode =>
  n !== undefined && n.title === f.title && n.url === f.url

/** Bỏ mọi thứ đã thêm. Chỉ gọi khi mục cũ còn nguyên. */
async function undo(journal: RestoreJournal): Promise<void> {
  const holderId = await findHolder(journal.holder)
  if (holderId) await chrome.bookmarks.removeTree(holderId)
  if (journal.fresh.length === 0) return
  const live = indexById(await liveRoots())
  for (const f of journal.fresh) if (isFresh(f, live.get(f.id))) await chrome.bookmarks.removeTree(f.id)
}

/** Bước 3 — chạy lại được từ bất kỳ chỗ nào nó bị ngắt. Lỗi chỉ ném ra khi CHƯA gỡ mục cũ nào. Trả số mục cũ giữ lại. */
async function finishSwap(journal: RestoreJournal): Promise<number> {
  const holderId = await findHolder(journal.holder)
  if (holderId) {
    const roots = await liveRoots()
    const fallbackId = fallbackRoot(roots).id
    const waiting = new Set((await chrome.bookmarks.getChildren(holderId)).map((n) => n.id))
    for (const f of journal.fresh) {
      if (!waiting.has(f.id)) continue
      const parentId = roots.some((r) => r.id === f.targetId) ? f.targetId : fallbackId
      await chrome.bookmarks.move(f.id, { parentId })
    }
    // `remove` (không phải removeTree): thư mục tạm còn sót gì thì báo lỗi, không cuốn theo.
    await chrome.bookmarks.remove(holderId)
  }
  const live = indexById(await liveRoots())
  let kept = 0
  for (const o of journal.old) {
    const node = live.get(o.id)
    if (!node) continue
    try {
      if ((await shapeOf(node)) === o.shape) await chrome.bookmarks.removeTree(o.id)
      else kept++
    } catch {
      kept++
    }
  }
  return kept
}

async function run(input: BookmarkNode[]): Promise<BookmarkRestoreResult> {
  const before = await bookmarksService.getFromBrowser()
  const roots = unwrapBookmarkRoot(before)
  // SEC-4: chỉ tạo lại link http(s) / ftp / file — bản sao lưu (Supabase / kho máy) có thể bị cài bookmarklet độc.
  const plan = planRestore(unwrapBookmarkRoot(filterUnsafeBookmarks(input).tree), roots)
  const incoming = [...plan.values()].flat()
  const restored = countBookmarkUrls(incoming)
  // Bản rỗng / hỏng: khôi phục = xóa sạch → từ chối.
  if (restored === 0) return { ok: false, reason: 'empty' }

  const current = editable(roots).flatMap((r) => r.children ?? [])
  const journal: RestoreJournal = {
    phase: 'adding',
    holder: `BBQOne · ${crypto.randomUUID()}`,
    restored,
    total: countBookmarkNodes(incoming),
    safetyLabel: null,
    fresh: [],
    old: [],
  }
  await writeState(journal)

  const settle = async (result: BookmarkRestoreResult): Promise<BookmarkRestoreResult> => {
    await writeState({ phase: 'done', result })
    return result
  }

  if (current.length > 0) {
    try {
      const label = buildBookmarkBackupLabel('before-restore')
      journal.safetyLabel = (await bookmarksService.saveBackup(before, label)).label ?? label
    } catch (e) {
      console.warn('[BBQOne] restore: safety backup failed', e)
      return settle({ ok: false, reason: 'backup-failed' })
    }
  }

  let kept: number
  try {
    const holder = await chrome.bookmarks.create({ parentId: fallbackRoot(roots).id, title: journal.holder })
    for (const [targetId, nodes] of plan) {
      for (const node of nodes) {
        const { id, title, url } = await createNode(holder.id, node)
        journal.fresh.push({ id, title, url, targetId })
      }
    }
    const [added] = (await chrome.bookmarks.getSubTree(holder.id)) as unknown as BookmarkNode[]
    if (countBookmarkNodes(added.children ?? []) !== journal.total) throw new Error('Restored items are incomplete')

    journal.old = await Promise.all(current.map(async (n) => ({ id: n.id, shape: await shapeOf(n) })))
    journal.phase = 'swapping'
    await writeState(journal)
    kept = await finishSwap(journal)
  } catch (e) {
    console.warn('[BBQOne] restore failed — undoing', e)
    // Hoàn lại cũng lỗi → nhật ký còn đó, lần chạy sau của worker thử lại.
    await undo(journal)
    return settle({ ok: false, reason: 'failed' })
  }
  // Ngoài try: mục cũ đã gỡ, từ đây lỗi gì cũng không được hoàn lại.
  return settle({ ok: true, restored: journal.restored, kept, safetyLabel: journal.safetyLabel })
}

/** Lượt trước bị ngắt (worker bị tắt, trình duyệt sập): làm nốt nếu mục mới đã đủ, không thì hoàn lại. */
async function recoverLeftover(): Promise<void> {
  const journal = await readState()
  if (!journal || journal.phase === 'done') return
  if (journal.phase === 'swapping') {
    const live = indexById(await liveRoots())
    const nodes = journal.fresh.map((f) => live.get(f.id))
    const complete =
      journal.fresh.every((f, i) => isFresh(f, nodes[i])) &&
      countBookmarkNodes(nodes.filter((n) => n !== undefined)) === journal.total
    // Đã gỡ mục cũ nào thì chỉ còn đường làm nốt.
    if (complete || journal.old.some((o) => !live.has(o.id))) {
      const kept = await finishSwap(journal)
      await writeState({
        phase: 'done',
        result: { ok: true, restored: journal.restored, kept, safetyLabel: journal.safetyLabel },
      })
      return
    }
  }
  await undo(journal)
  await writeState({ phase: 'done', result: { ok: false, reason: 'interrupted' } })
}

// ── Service worker ───────────────────────────────────────────────────────────────────────────────────────────────

let running = false

/** Đang thêm / gỡ hàng loạt — tự sao lưu phải đợi (không chụp cây dở dang). */
export function isBookmarkRestoreRunning(): boolean {
  return running
}

export async function restoreBookmarks(tree: BookmarkNode[]): Promise<BookmarkRestoreResult> {
  if (running) return { ok: false, reason: 'busy' }
  running = true
  try {
    return await withWebLock(BOOKMARK_WRITE_LOCK, async () => {
      await recoverLeftover()
      return run(tree)
    })
  } catch (e) {
    console.warn('[BBQOne] restore failed', e)
    return { ok: false, reason: 'failed' }
  } finally {
    running = false
  }
}

/** Gọi mỗi lần worker khởi động và khi popup mở: đang chạy → chờ xong; bị ngắt → làm nốt / hoàn lại. */
export async function settleBookmarkRestore(): Promise<void> {
  try {
    await withWebLock(BOOKMARK_WRITE_LOCK, recoverLeftover)
  } catch (e) {
    console.warn('[BBQOne] restore: could not settle the interrupted run', e)
  }
}

const RESTORE_MESSAGE = 'bbq-restore-bookmarks'
const SETTLE_MESSAGE = 'bbq-settle-bookmark-restore'

export function isRestoreBookmarksMessage(msg: unknown): msg is { type: typeof RESTORE_MESSAGE; tree: BookmarkNode[] } {
  const m = msg as { type?: unknown; tree?: unknown } | null
  return typeof m === 'object' && m !== null && m.type === RESTORE_MESSAGE && Array.isArray(m.tree)
}

export function isSettleBookmarkRestoreMessage(msg: unknown): boolean {
  return typeof msg === 'object' && msg !== null && (msg as { type?: unknown }).type === SETTLE_MESSAGE
}

// ── Popup ────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Lượt khôi phục đang chạy (hoặc bị ngắt), hay đã xong mà chưa báo; không có gì → `null`. */
export async function peekBookmarkRestore(): Promise<'running' | 'done' | null> {
  const state = await readState()
  if (!state) return null
  return state.phase === 'done' ? 'done' : 'running'
}

/** Lấy kết quả một lần. Còn chạy / bị ngắt → đánh thức service worker và chờ nó xong. */
export async function takeBookmarkRestoreResult(): Promise<BookmarkRestoreResult | null> {
  let state = await readState()
  if (state && state.phase !== 'done') {
    await chrome.runtime.sendMessage({ type: SETTLE_MESSAGE }).catch(() => {})
    state = await readState()
    // Worker chưa làm nốt / hoàn lại được: vẫn phải nói (nhật ký giữ lại để lần sau thử tiếp).
    if (state && state.phase !== 'done') return { ok: false, reason: 'interrupted' }
  }
  if (!state) return null
  await chrome.storage.local.remove(BBQ_BOOKMARK_RESTORE_KEY)
  return state.result
}

export async function requestBookmarkRestore(tree: BookmarkNode[]): Promise<BookmarkRestoreResult> {
  if (!Array.isArray(tree)) return { ok: false, reason: 'empty' }
  const reply = (await chrome.runtime
    .sendMessage({ type: RESTORE_MESSAGE, tree: toStorable(tree) })
    .catch(() => null)) as BookmarkRestoreResult | null
  // Lượt khác đang chạy, hoặc chưa bắt đầu gì → không có kết quả nào để lấy.
  if (reply && !reply.ok && (reply.reason === 'busy' || reply.reason === 'empty')) return reply
  // Worker bị tắt giữa chừng thì không có trả lời — kết quả nằm ở nhật ký.
  return (await takeBookmarkRestoreResult()) ?? reply ?? { ok: false, reason: 'failed' }
}
