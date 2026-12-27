import type { BookmarkNode } from '@/types/bookmark'

/**
 * C15: `chrome.bookmarks.getTree()` bọc mọi thứ trong một nút gốc không tên (id `0`) → cây hiện "(no name)" ở đầu
 * và đường dẫn tìm kiếm bắt đầu bằng "(no name) > …". Chỉ dùng khi HIỂN THỊ — sao lưu / khôi phục / xuất giữ cây đủ.
 */
export function unwrapBookmarkRoot(nodes: BookmarkNode[]): BookmarkNode[] {
  if (nodes.length !== 1) return nodes
  const [only] = nodes
  if (only.url || (only.title ?? '').trim() || !only.children) return nodes
  return only.children
}

/** S11: số bookmark (nút có `url`) trong cây — đếm trước khi "Xóa tất cả" để báo lại người dùng. */
export function countBookmarkUrls(nodes: BookmarkNode[]): number {
  let n = 0
  for (const node of nodes) {
    if (node.url) n++
    if (node.children) n += countBookmarkUrls(node.children)
  }
  return n
}

/** Mọi nút (link + thư mục) trong danh sách, tính cả con. */
export function countBookmarkNodes(nodes: BookmarkNode[]): number {
  return nodes.reduce((n, node) => n + 1 + countBookmarkNodes(node.children ?? []), 0)
}

export type BookmarkRootKind = 'bar' | 'other' | 'mobile' | 'managed'

const KIND_BY_TYPE: Record<string, BookmarkRootKind> = {
  'bookmarks-bar': 'bar',
  other: 'other',
  mobile: 'mobile',
  managed: 'managed',
}
/** Chromium cố định id của ba thư mục gốc — dùng cho Chrome cũ và bản sao lưu cũ (chưa có `folderType`). */
const KIND_BY_ID: Record<string, BookmarkRootKind> = { '1': 'bar', '2': 'other', '3': 'mobile' }

/** B1: loại của một thư mục gốc. Không theo thứ tự — Chrome ẩn thư mục Mobile khi trống nên thứ tự đổi. */
export function bookmarkRootKind(node: BookmarkNode): BookmarkRootKind | null {
  if (node.unmodifiable) return 'managed'
  if (node.folderType) return KIND_BY_TYPE[node.folderType] ?? null
  return KIND_BY_ID[node.id] ?? null
}
