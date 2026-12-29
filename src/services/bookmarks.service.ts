import { supabase } from './supabase'
import { hashBookmarkTree, setPersistedBookmarkTreeHash } from '@/utils/bookmarkFingerprint'
import { unwrapBookmarkRoot } from '@/utils/bookmarkTree'
import type { BookmarkBackup, BookmarkGlobalHit, BookmarkNode } from '@/types/bookmark'
import { isAuthenticated } from '@/services/localFirst/authMode'
import { storeOpenedFor } from '@/services/localFirst/foreignStash'
import { localBookmarksService } from '@/services/localFirst/localBookmarks.service'
import { foldText } from '@/utils/foldText'
import { BOOKMARK_WRITE_LOCK, tryWebLock } from '@/utils/webLock'

/** Hàng raw từ Supabase (`encrypted` / `payload_*`: di sản Bookmark PIN đã gỡ — S3a). */
interface BookmarkBackupRow {
  id: string
  user_id: string
  label: string
  tree_json: BookmarkNode[] | null
  encrypted: boolean
  payload_iv: string | null
  payload_ciphertext: string | null
  browser_hint: string
  created_at: string
}

export const bookmarksService = {
  /** Đọc toàn bộ bookmark từ Chrome API */
  async getFromBrowser(): Promise<BookmarkNode[]> {
    return chrome.bookmarks.getTree() as unknown as BookmarkNode[]
  },

  /**
   * Danh sách backup từ Supabase (máy chủ chỉ giữ 20 bản mới nhất mỗi tài khoản — trigger trim_bookmark_backups) hoặc
   * kho máy khi chưa đăng nhập.
   */
  async listBackups(): Promise<BookmarkBackup[]> {
    if (!(await isAuthenticated())) {
      const localBackups = await localBookmarksService.listBackups()
      return localBackups.map((b) => ({ ...b, user_id: '' }) as BookmarkBackup)
    }

    const { data: rows, error } = await supabase
      .from('bookmark_backups')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(20)
    if (error) throw new Error(error.message)
    if (!rows?.length) return []

    // S3a: Bookmark PIN đã gỡ — row mã hóa bằng PIN (lúc gỡ: 0 row) không đọc được nữa → bỏ qua;
    // không trả cây rỗng (khôi phục cây rỗng = xóa sạch bookmark trình duyệt).
    return (rows as BookmarkBackupRow[])
      .filter((raw) => !raw.encrypted)
      .map((raw) => ({
        id: raw.id,
        user_id: raw.user_id,
        label: raw.label,
        tree_json: (raw.tree_json ?? []) as BookmarkNode[],
        browser_hint: raw.browser_hint,
        created_at: raw.created_at,
        encrypted: false,
      }))
  },

  /** Lưu snapshot lên Supabase (logged in) hoặc local storage (anonymous). H12: `signedIn` = làm cho người đang đăng nhập; họ ra trong lúc chờ thì báo lỗi, đừng để bản này cho người đến sau. */
  async saveBackup(tree: BookmarkNode[], label?: string, signedIn = storeOpenedFor() !== null): Promise<BookmarkBackup> {
    if (!(await isAuthenticated())) {
      if (signedIn) throw new Error('Not authenticated')
      const local = await localBookmarksService.saveBackup(tree, label)
      return { ...local, user_id: '' } as BookmarkBackup
    }

    const { data: { user } } = await supabase.auth.getUser()
    if (!user) throw new Error('Not authenticated')

    const browserHint = navigator.userAgent.includes('Edg') ? 'edge'
      : navigator.userAgent.includes('Chrome') ? 'chrome' : 'other'

    const { data, error } = await supabase
      .from('bookmark_backups')
      .insert({
        user_id: user.id,
        label: label ?? new Date().toLocaleString('sv'),
        tree_json: tree,
        encrypted: false,
        browser_hint: browserHint,
      })
      .select()
      .single()
    if (error) throw new Error(error.message)
    await setPersistedBookmarkTreeHash(await hashBookmarkTree(tree))
    return {
      ...(data as BookmarkBackup),
      tree_json: tree,
      encrypted: false,
    }
  },

  /** Xóa 1 backup (cloud hoặc local tùy mode) */
  async deleteBackup(id: string): Promise<void> {
    if (!(await isAuthenticated())) {
      await localBookmarksService.deleteBackup(id)
      return
    }
    const { error } = await supabase
      .from('bookmark_backups')
      .delete()
      .eq('id', id)
    if (error) throw new Error(error.message)
  },

  /**
   * Xóa toàn bộ bookmark hiện có (giữ các folder gốc của Chromium: bar / Other / Mobile — chỉ xóa con).
   * Đang khôi phục → `false`, chưa xóa gì.
   */
  async deleteAllFromBrowser(): Promise<boolean> {
    return tryWebLock(BOOKMARK_WRITE_LOCK, removeChildrenOfRootTopFolders)
  },

  /** Export ra file HTML (Netscape Bookmark Format) — compatible mọi browser */
  exportAsHTML(tree: BookmarkNode[]): void {
    const lines: string[] = [
      '<!DOCTYPE NETSCAPE-Bookmark-file-1>',
      '<!-- This is an automatically generated file. -->',
      '<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">',
      '<TITLE>Bookmarks</TITLE>',
      '<H1>Bookmarks</H1>',
      '<DL><p>',
    ]
    function walk(nodes: BookmarkNode[], indent = 1): void {
      const pad = '    '.repeat(indent)
      for (const n of nodes) {
        if (n.url) {
          // SEC-7: link cũng escape — `"` trong bookmarklet không thoát được khỏi thuộc tính của file xuất.
          lines.push(`${pad}<DT><A HREF="${escHtml(n.url)}">${escHtml(n.title)}</A>`)
        } else {
          lines.push(`${pad}<DT><H3>${escHtml(n.title)}</H3>`)
          lines.push(`${pad}<DL><p>`)
          if (n.children) walk(n.children, indent + 1)
          lines.push(`${pad}</DL><p>`)
        }
      }
    }
    const root = tree[0]
    if (root?.children) walk(root.children)
    lines.push('</DL><p>')
    const blob = new Blob([lines.join('\n')], { type: 'text/html' })
    chrome.downloads.download({
      url: URL.createObjectURL(blob),
      filename: `bookmarks-${Date.now()}.html`,
    })
  },

  /** Lọc tree theo chuỗi (title + url), giữ cấu trúc thư mục nếu có nhánh khớp. */
  filterBookmarkTreeByQuery(nodes: BookmarkNode[], query: string): BookmarkNode[] {
    const needle = foldText(query.trim())
    if (!needle) return nodes

    function walk(n: BookmarkNode): BookmarkNode | null {
      if (n.url) {
        return foldText(`${n.title}\t${n.url}`).includes(needle) ? n : null
      }
      const kids = n.children
      const nextChildren: BookmarkNode[] = []
      if (kids?.length) {
        for (const c of kids) {
          const w = walk(c)
          if (w) nextChildren.push(w)
        }
      }
      const folderTitleHit = foldText(n.title).includes(needle)
      if (folderTitleHit || nextChildren.length > 0) {
        return { ...n, children: nextChildren }
      }
      return null
    }

    const out: BookmarkNode[] = []
    for (const node of nodes) {
      const w = walk(node)
      if (w) out.push(w)
    }
    return out
  },

  /**
   * Tìm kiếm toàn cục: gom mọi URL bookmark trong LIVE + từng bản backup (tree JSON),
   * khớp theo path / title / url (không phân biệt hoa thường, dấu).
   * B11: mỗi bookmark (tên + link) hiện một lần — ở trình duyệt nếu còn, không thì ở bản sao lưu mới nhất có nó.
   */
  searchBookmarkGlobalHits(
    query: string,
    liveTree: BookmarkNode[],
    backups: BookmarkBackup[],
  ): BookmarkGlobalHit[] {
    const needle = foldText(query.trim())
    if (!needle) return []

    function rowMatches(path: string, title: string, url: string): boolean {
      return foldText(`${path}\t${title}\t${url}`).includes(needle)
    }

    const out: BookmarkGlobalHit[] = []
    /** Tên + link đã hiện ở nguồn trước. */
    const shown = new Set<string>()

    function pushFromRows(
      rows: { id: string; title: string; url: string; path: string }[],
      sourceKey: 'live' | string,
      sourceLabel: string,
    ): void {
      /** Cùng nguồn: chỉ gộp bản trùng trong cùng thư mục — ở hai thư mục là hai chỗ khác nhau. */
      const here = new Set<string>()
      const keys: string[] = []
      for (const r of rows) {
        const key = `${r.title}\t${r.url}`
        const place = `${r.path}\t${r.url}`
        if (shown.has(key) || here.has(place) || !rowMatches(r.path, r.title, r.url)) continue
        here.add(place)
        keys.push(key)
        out.push({
          sourceKey,
          sourceLabel,
          id: r.id,
          title: r.title,
          url: r.url,
          path: r.path,
        })
      }
      for (const key of keys) shown.add(key)
    }

    pushFromRows(
      flattenBookmarkUrls(liveTree),
      'live',
      'Live browser',
    )
    for (const bk of backups) {
      pushFromRows(
        flattenBookmarkUrls(bk.tree_json),
        bk.id,
        `Backup · ${bk.label}`,
      )
    }

    return out
  },
}

/** Xóa hết node con dưới các folder cấp 1 (Bookmarks bar, Other bookmarks, …). */
async function removeChildrenOfRootTopFolders(): Promise<void> {
  const tree = (await chrome.bookmarks.getTree()) as unknown as BookmarkNode[]
  const root = tree[0]
  if (!root?.children) return
  for (const topFolder of root.children) {
    const existing = await chrome.bookmarks.getChildren(topFolder.id).catch(() => [])
    for (const child of existing) {
      await chrome.bookmarks.removeTree(child.id).catch(() => {})
    }
  }
}

function escHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

/** Gom mọi node có URL kèm đường dẫn thư mục (để search global). */
function flattenBookmarkUrls(nodes: BookmarkNode[]): { id: string; title: string; url: string; path: string }[] {
  const acc: { id: string; title: string; url: string; path: string }[] = []

  function walk(list: BookmarkNode[], parentPath: string): void {
    for (const n of list) {
      const seg = (n.title ?? '').trim() || '(no name)'
      const path = parentPath ? `${parentPath} > ${seg}` : seg
      if (n.url) {
        acc.push({
          id: n.id,
          title: (n.title ?? '').trim() || n.url,
          url: n.url,
          path,
        })
      }
      if (n.children?.length) walk(n.children, path)
    }
  }

  walk(unwrapBookmarkRoot(nodes), '')
  return acc
}
