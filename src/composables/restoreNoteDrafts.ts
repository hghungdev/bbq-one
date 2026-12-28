import { clearNoteDraft, readNoteDrafts, shouldApplyDraft, type NoteDraft } from '@/services/noteDraft.service'
import { wroteBefore } from '@/services/guardedUpdate'
import { useAccountCryptoStore } from '@/stores/accountCrypto'
import { useAuthStore } from '@/stores/auth'
import { useFoldersStore } from '@/stores/folders'
import { useNotesStore } from '@/stores/notes'
import { useSecureFolderStore } from '@/stores/secureFolder'
import type { Note, NoteBody } from '@/types'
import { isEncryptedEnvelope } from '@/utils/secureCrypto'
import { stashConflictBackup } from '@/utils/syncConflict'
import { textCovers } from '@/utils/text'

/**
 * `no` = chưa tải lần nào từ lúc mở (lúc này không gọi máy chủ) · `failed` = đã thử mà không tải được (mất mạng, máy chủ lỗi) · `yes` = danh sách đang
 * có là đủ, mới.
 */
export type NotesLoaded = 'no' | 'failed' | 'yes'

/**
 * QC1: áp lại chữ mà cửa sổ trước chưa kịp lưu (popup bị đóng, máy chủ lỗi, thư mục bị khóa). Nháp nào chưa áp được (còn khóa, chưa tải xong) thì để
 * nguyên cho lần sau. R2: chữ của ghi chú đã có thì nhận ngay trên máy, không chờ mạng. Trả true = vừa nhận được gì đó, nên gửi đi luôn.
 */
export async function restoreNoteDrafts(loaded: NotesLoaded): Promise<boolean> {
  const notes = useNotesStore()
  const drafts = await readNoteDrafts(notes.editorHoldsDraft)
  if (drafts.length === 0) return false
  let done = false
  await useSecureFolderStore().decryptLoadedSecureRows()
  await useAccountCryptoStore().decryptLoadedAccountRows()
  for (const draft of drafts) {
    try {
      if (!(await applyDraft(draft, loaded))) continue
      await clearNoteDraft(draft, true)
      done = true
    } catch (e) {
      console.warn('[BBQOne] Note draft kept for later:', e)
    }
  }
  return done
}

/** true = xong với nháp này (đã áp, hoặc không còn gì để áp) → xóa được. */
async function applyDraft(d: NoteDraft, loaded: NotesLoaded): Promise<boolean> {
  const notes = useNotesStore()
  const folders = useFoldersStore()
  const account = useAccountCryptoStore()
  const note = notes.notes.find((n) => n.id === d.noteId)
  const folderId = note?.folder_id ?? d.folderId ?? null
  if (folderId && (useSecureFolderStore().isFolderLocked(folderId) || useSecureFolderStore().isRefreshing(folderId))) return false
  if (!folders.isSecureFolder(folderId) && account.isEnabled() && !account.isUnlocked()) return false
  // S2C1.6: chưa biết account có mã hóa không → chỉ nhận chữ thường vào ghi chú vốn đang nằm trên máy dạng chữ thường; còn lại đợi biết đã.
  const unsure = useAuthStore().isAuthenticated && !account.fetched
  if (unsure && (!note || isEncryptedEnvelope(d.content ?? d.title ?? ''))) return false
  if (note && isEncryptedEnvelope(note.title)) return false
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
      if (made.title !== title) await notes.takeText('note', made.id, title)
    } else {
      // Đã lên được máy chủ một phần. Có nơi khác viết tiếp vào đó rồi thì không đụng, chỉ cất bản của mình.
      const written = notes.bodiesForNote(d.noteId).find((b) => !textCovers(content, b.content))
      if (written) {
        await keepMine('note_body', written, folderId, content)
        return true
      }
      if (loaded === 'no' && !notes.bodies.some((b) => b.id === d.bodyId)) return false
      if (note.title !== title) await notes.takeText('note', d.noteId, title)
    }
    if (!notes.bodies.some((b) => b.id === d.bodyId)) await notes.createBodyForNote(d.noteId, d.bodyId)
    if (content !== '') await notes.takeText('note_body', d.bodyId!, content)
    return true
  }

  // Ghi chú không còn: tải xong rồi mà vẫn không thấy = đã bị xóa.
  if (!note) return loaded === 'yes'

  if (d.kind === 'title') {
    const title = (await open(d.title)).trim()
    if (title === '' || title === note.title) return true
    // Tên đã được nơi khác đổi → tôn trọng bản đó, cất tên gõ dở. Tên mà chính cửa sổ kia vừa gửi thì không phải nơi khác.
    if ((await open(d.base)) === note.title || (await sentBefore('notes', note, d))) await notes.takeText('note', note.id, title)
    else await keepMine('note', note, folderId, title)
    return true
  }

  const body = notes.bodies.find((b) => b.id === d.bodyId)
  if (!body) return loaded === 'yes'
  if (isEncryptedEnvelope(body.content)) return false
  const content = await open(d.content)
  if (content === body.content) return true
  // Nháp viết tiếp từ đúng bản đang có, hoặc từ bản mà cửa sổ kia vừa gửi đi, hoặc đã gồm đủ chữ của nó.
  const sameBase = d.base !== undefined && (await open(d.base)) === body.content
  const continues = sameBase || d.baselineUpdatedAt === body.updated_at || textCovers(content, body.content) || (await sentBefore('note_bodies', body, d))
  if (!continues && !shouldApplyDraft(d, body)) {
    if (!textCovers(body.content, content)) await keepMine('note_body', body, folderId, content)
    return true
  }
  // R3: nháp gõ sau nhưng chưa từng thấy bản này (máy khác vừa viết) → cất bản đó rồi mới thay.
  if (!continues) await notes.keepOverwritten('note_body', { ...body }, folderId, content, [])
  await notes.takeText('note_body', body.id, content)
  return true
}

/** Nháp luôn mới hơn mọi thứ cửa sổ của nó đã gửi (ghi nháp trước, gửi sau; gửi xong thì xóa). */
async function sentBefore(table: 'notes' | 'note_bodies', row: Note | NoteBody, d: NoteDraft): Promise<boolean> {
  return wroteBefore(table, row.id, row, d.owner)
}

/** Bản trong kho mới hơn nháp → giữ bản đó, cất chữ của nháp vào "Xung đột đồng bộ". */
async function keepMine(kind: 'note' | 'note_body', row: Note | NoteBody, folderId: string | null, text: string): Promise<void> {
  const seal = useNotesStore().sealerFor(folderId)
  if (!seal || text === '') return
  const sealed = 'title' in row ? { ...row, title: await seal(text) } : { ...row, label: await seal(row.label), content: await seal(text) }
  await stashConflictBackup(kind, sealed)
}
