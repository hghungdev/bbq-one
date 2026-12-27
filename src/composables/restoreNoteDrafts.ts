import { clearNoteDraft, readNoteDrafts, shouldApplyDraft, type NoteDraft } from '@/services/noteDraft.service'
import { useAccountCryptoStore } from '@/stores/accountCrypto'
import { useFoldersStore } from '@/stores/folders'
import { useNotesStore } from '@/stores/notes'
import { useSecureFolderStore } from '@/stores/secureFolder'
import { stashConflictBackup } from '@/utils/syncConflict'
import { textCovers } from '@/utils/text'

/**
 * `no` = chưa tải lần nào từ lúc mở · `failed` = đã thử mà không tải được (mất mạng, máy chủ lỗi) · `yes` = danh sách đang có là đủ, mới.
 */
export type NotesLoaded = 'no' | 'failed' | 'yes'

/**
 * QC1: áp lại chữ mà cửa sổ trước chưa kịp lưu (popup bị đóng, máy chủ lỗi, thư mục bị khóa). Nháp nào chưa áp được (còn khóa, chưa tải xong) thì để
 * nguyên cho lần sau.
 */
export async function restoreNoteDrafts(loaded: NotesLoaded): Promise<void> {
  const notes = useNotesStore()
  const drafts = await readNoteDrafts(notes.editorHoldsDraft)
  if (drafts.length === 0) return
  await useSecureFolderStore().decryptLoadedSecureRows()
  await useAccountCryptoStore().decryptLoadedAccountRows()
  for (const draft of drafts) {
    try {
      if (await applyDraft(draft, loaded)) await clearNoteDraft(draft)
    } catch (e) {
      console.warn('[BBQOne] Note draft kept for later:', e)
    }
  }
}

/** true = xong với nháp này (đã áp, hoặc không còn gì để áp) → xóa được. */
async function applyDraft(d: NoteDraft, loaded: NotesLoaded): Promise<boolean> {
  const notes = useNotesStore()
  const folders = useFoldersStore()
  const account = useAccountCryptoStore()
  const note = notes.notes.find((n) => n.id === d.noteId)
  const folderId = note?.folder_id ?? d.folderId ?? null
  if (folderId && useSecureFolderStore().isFolderLocked(folderId)) return false
  if (!folders.isSecureFolder(folderId) && account.isEnabled() && !account.isUnlocked()) return false
  const open = (text = ''): Promise<string> => notes.openText(folderId, text)

  if (d.kind === 'new') {
    const title = (await open(d.title)).trim()
    const content = await open(d.content)
    if (title === '') return true
    if (!note) {
      if (loaded === 'no') return false
      if (!folders.folders.some((f) => f.id === folderId)) return loaded === 'yes'
      // Lượt trước có thể vừa kịp tạo trên máy chủ với tên gõ dở → nhận lại đúng hàng đó rồi sửa tên.
      const made = await notes.createNote(folderId, title, () => false, { note: d.noteId, body: d.bodyId! })
      if (made.title !== title) await notes.updateNote(made.id, { title })
    } else {
      // Đã lên được máy chủ một phần. Có nơi khác viết tiếp vào đó rồi thì không đụng, chỉ cất bản của mình.
      const written = notes.bodiesForNote(d.noteId).find((b) => !textCovers(content, b.content))
      if (written) {
        await keepMine(written, folderId, content)
        return true
      }
      if (note.title !== title) await notes.updateNote(d.noteId, { title })
    }
    if (!notes.bodies.some((b) => b.id === d.bodyId)) await notes.createBodyForNote(d.noteId, d.bodyId)
    if (content !== '') await notes.updateBody(d.bodyId!, { content })
    return true
  }

  // Ghi chú không còn: tải xong rồi mà vẫn không thấy = đã bị xóa.
  if (!note) return loaded === 'yes'

  if (d.kind === 'title') {
    const title = (await open(d.title)).trim()
    // Tên đã được nơi khác đổi → tôn trọng bản đó.
    if (title !== '' && title !== note.title && (await open(d.base)) === note.title) await notes.updateNote(note.id, { title })
    return true
  }

  const body = notes.bodies.find((b) => b.id === d.bodyId)
  if (!body) return loaded === 'yes'
  const content = await open(d.content)
  if (content === body.content) return true
  if (shouldApplyDraft(d, body)) await notes.updateBody(body.id, { content })
  else if (!textCovers(body.content, content)) await keepMine(body, folderId, content)
  return true
}

/** Bản trong kho mới hơn nháp → giữ bản đó, cất chữ của nháp vào "Xung đột đồng bộ". */
async function keepMine(body: { id: string; label: string }, folderId: string | null, content: string): Promise<void> {
  const seal = useNotesStore().sealerFor(folderId)
  if (!seal || content === '') return
  await stashConflictBackup('note_body', { ...body, label: await seal(body.label), content: await seal(content) })
}
