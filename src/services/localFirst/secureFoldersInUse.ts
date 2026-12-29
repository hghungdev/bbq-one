import { BBQ_HELD_DRAFTS_KEY, NOTE_BODIES_CACHE_KEY, NOTES_CACHE_KEY } from '@/constants/storage'
import { LOCAL_STORAGE_KEYS, type LocalFolder } from '@/types/localFirst'

type Row = { id: string; note_id?: string; folder_id?: string | null; updated_at?: string; synced_at?: string | null; __synced?: boolean }
const KEYS = LOCAL_STORAGE_KEYS

/** Những khóa cần đọc để biết thư mục nào còn chữ chưa gửi. */
export const UNSENT_KEYS = [KEYS.notes, KEYS.noteBodies, NOTES_CACHE_KEY, NOTE_BODIES_CACHE_KEY, BBQ_HELD_DRAFTS_KEY]

/**
 * S3 (QC11): thư mục BẢO MẬT nào còn chữ chưa gửi trên máy này (ghi chú chờ gửi, bản sửa, nháp), ở dạng xếp được vào kho chờ gửi. Chữ đó là bản mã; thư mục bị xóa ở máy khác thì salt và
 * bản kiểm mật khẩu mất theo, chữ còn mà không gì mở được nữa. Xếp lại thư mục vào kho chờ: máy chủ vẫn còn nó thì lượt gửi bỏ qua (chỉ THÊM), hết rồi thì nó có lại, cùng đúng những
 * chữ chưa gửi, mở bằng mật khẩu cũ. `stored` = nội dung các khóa ở trên · `owner`: nháp của ai.
 */
export function secureFoldersInUse(known: readonly (LocalFolder & { user_id?: string })[], stored: Record<string, unknown>, owner: string): LocalFolder[] {
  const rows = (key: string): Row[] => (Array.isArray(stored[key]) ? (stored[key] as Row[]) : [])
  const edited = (r: Row): boolean => !r.synced_at || new Date(r.updated_at ?? 0) > new Date(r.synced_at)
  const folderOf = new Map([...rows(NOTES_CACHE_KEY), ...rows(KEYS.notes)].map((n) => [n.id, n.folder_id]))
  const unsent = [...rows(KEYS.notes).filter((r) => !r.__synced), ...rows(KEYS.noteBodies).filter((r) => !r.__synced), ...rows(NOTES_CACHE_KEY).filter(edited), ...rows(NOTE_BODIES_CACHE_KEY).filter(edited)]
  const drafts = Object.values((stored[BBQ_HELD_DRAFTS_KEY] as Record<string, { account?: string; noteId?: string; folderId?: string | null }> | undefined) ?? {}).filter((d) => d?.account === owner)
  const used = new Set([...unsent.map((r) => (r.note_id ? folderOf.get(r.note_id) : r.folder_id)), ...drafts.map((d) => d.folderId ?? folderOf.get(d.noteId ?? ''))])
  return known.filter((f) => f.is_secure && f.secure_salt && used.has(f.id)).map(({ user_id: _u, ...f }) => ({ ...f, __synced: false }))
}
