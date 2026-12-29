<script setup lang="ts">
import { useEditor, EditorContent } from '@tiptap/vue-3'
import { noteEditorExtensions } from '@/utils/noteEditorExtensions'
import type { Editor } from '@tiptap/core'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import AppIcon from '@/components/ui/AppIcon.vue'
import EmptyState from '@/components/ui/EmptyState.vue'
import { clearNoteDraft, saveNoteDraft, type DraftRef, type NoteDraft } from '@/services/noteDraft.service'
import { isRowMissingOnServerError } from '@/utils/syncConflict'
import { isNetworkError } from '@/utils/networkErrors'
import { useFoldersStore } from '@/stores/folders'
import { useNotesStore } from '@/stores/notes'
import { useSecureFolderStore } from '@/stores/secureFolder'
import { useLangStore } from '@/stores/uiLang'
import type { NoteBody } from '@/types'
import { codeHighlightPlugin } from '@/utils/codeHighlightPlugin'
import { createSaveQueue } from '@/utils/saveQueue'
import { copyTextToClipboard } from '@/utils/clipboard'
import { isEncryptedEnvelope } from '@/utils/secureCrypto'
import type { EditorView } from '@tiptap/pm/view'
import { firstBlockText } from '@/utils/text'
import { handleNoteEditorPaste } from '@/utils/pastePlainText'

const notesStore = useNotesStore()
const foldersStore = useFoldersStore()
const secureStore = useSecureFolderStore()
const { t } = useLangStore()
const copyFeedback = ref(false)
let copyFeedbackTimer: ReturnType<typeof setTimeout> | null = null

let saveTimer: ReturnType<typeof setTimeout> | null = null
let draftTimer: ReturnType<typeof setTimeout> | null = null

/**
 * U40: khung soạn đang giữ chữ của phần nội dung nào. KHÔNG suy từ `activeBodyId`: lựa chọn đổi trước, chữ trong khung đổi sau
 * → suy từ đó là lưu nhầm ghi chú. `heldDirty` cũng riêng ở đây vì `notesStore.isDirty` dùng chung cho cả tên lẫn đồng bộ.
 */
let heldId: string | null = null
let heldDirty = false
/** Nội dung trong kho ứng với chữ đang hiện (để biết khi nơi khác đổi nó). */
let heldContent: string | undefined
/** T1: ghi chú vừa đổi dưới tay người dùng, khung soạn chưa nhận chữ (leaveCaret). */
let caretAway = false
/** Q3: bản mà chữ trong khung soạn (theo phần) / tên đang sửa (theo ghi chú) xuất phát từ đó — store so để biết có đang đè bản nơi khác không. */
const bodyBases = new Map<string, string>()
const titleBases = new Map<string, string>()

/**
 * H9 (QC11): chữ trong khung soạn và trong hai hàng đợi dưới đây thuộc về phiên nào. Phiên hết (hoặc phải nhập mã) thì hàng của ghi chú rời RAM, lưu tiếp là lưu vào chỗ trống: store trả về
 * êm, hàng đợi tưởng đã xong rồi xóa nháp — nơi duy nhất còn giữ chữ. Nên buông hết ở đây, để nháp lại, người đó vào lại thì App áp.
 */
class LeftError extends Error {}
let session = notesStore.sessionMark()
/** true = phiên vừa đổi: mọi thứ của phiên trước đã được buông. */
function letGo(): boolean {
  if (session === notesStore.sessionMark()) return false
  session = notesStore.sessionMark()
  const held = heldDirty || bodySaves.hasUnsaved() || titleSaves.hasUnsaved()
  heldDirty = false
  saveErrorLine = null
  cancelScheduledSave()
  draftTimer = stopTimer(draftTimer)
  retryTimer = stopTimer(retryTimer)
  titleTimer = stopTimer(titleTimer)
  bodySaves.forget(() => true)
  titleSaves.forget(() => true)
  if (held) notesStore.freedDrafts++
  return true
}

/** Lượt lưu đang bay mà người đó đã ra: hàng rời RAM rồi thì store cũng trả về êm. Không biết máy chủ có nhận không → không phải "đã lưu", nháp ở lại. */
function stillIn(mine: number): void {
  if (mine !== notesStore.sessionMark()) throw new LeftError()
}

const bodySaves = createSaveQueue({
  write: async (id, content) => {
    if (letGo()) throw new LeftError()
    const mine = session
    await notesStore.updateBody(id, { content }, bodyBases.get(id))
    stillIn(mine)
    if (id === heldId) bodyBases.set(id, content)
    else bodyBases.delete(id)
  },
  onSaved: (id) => {
    if (letGo()) return
    // R3: còn chữ mới hơn bản vừa lưu → ghi lại nháp, để nó biết mình viết tiếp từ bản này.
    const next = bodySaves.unsaved(id)
    if (id === heldId && heldDirty) writeDrafts()
    else if (next !== undefined) keepBodyDraft(id, next)
    else void clearNoteDraft({ kind: 'body', noteId: '', bodyId: id })
    afterSaved()
  },
  onError: onSaveError, // N10: mọi lỗi lưu đi qua onAutosaveFailed — không có unhandled rejection
})
const titleSaves = createSaveQueue({
  write: async (id, title) => {
    if (letGo()) throw new LeftError()
    const mine = session
    await notesStore.updateNote(id, { title }, titleBases.get(id))
    stillIn(mine)
    if (id === titleNoteId) titleBases.set(id, title)
    else titleBases.delete(id)
  },
  onSaved: (id) => {
    if (letGo()) return
    const next = titleSaves.unsaved(id)
    if (id === titleNoteId && titleTimer !== null) writeDrafts()
    else if (next !== undefined) keepTitleDraft(id, next)
    else void clearNoteDraft({ kind: 'title', noteId: id })
    afterSaved()
  },
  onError: onSaveError,
})
const holdsBody = (id: string): boolean => bodySaves.unsaved(id) !== undefined || (id === heldId && heldDirty)
const holdsTitle = (id: string): boolean => titleSaves.unsaved(id) !== undefined || (id === titleNoteId && titleTimer !== null)

/** Lưu xong một thứ thì store xóa dấu "chưa lưu" chung → bật lại nếu ở đây còn chữ chưa lưu. */
function keepDirtyFlag(): void {
  if (heldDirty || bodySaves.hasUnsaved() || titleSaves.hasUnsaved()) notesStore.setDirty(true)
}

const RETRY_MS = 10_000
let retryTimer: ReturnType<typeof setTimeout> | null = null
let saveErrorLine: string | null = null
function retrySaves(): void {
  if (letGo()) return
  retryTimer = stopTimer(retryTimer)
  void bodySaves.retry()
  void titleSaves.retry()
}

function afterSaved(): void {
  keepDirtyFlag()
  // Vừa lưu được một thứ → thử lại luôn những thứ lượt trước bị từ chối; hết sạch thì gỡ dòng báo lỗi.
  if (bodySaves.hasUnsaved() || titleSaves.hasUnsaved()) retrySaves()
  else if (saveErrorLine !== null && notesStore.loadError === saveErrorLine) notesStore.loadError = saveErrorLine = null
}

/** Đã khóa hoặc ghi chú không còn thì thử lại vô ích, và không được giữ bản rõ của thư mục khóa. */
function onSaveError(e: unknown): boolean {
  if (e instanceof LeftError || letGo()) return false
  onAutosaveFailed(e)
  const locked = e instanceof Error && (e.message === 'Folder locked' || e.message === 'Account locked')
  if (locked || isRowMissingOnServerError(e)) return false
  retryTimer ??= setTimeout(retrySaves, RETRY_MS)
  return true
}

const bodiesForEditor = computed(() => {
  const nid = notesStore.activeNoteId
  if (!nid) return []
  return notesStore.bodiesForNote(nid)
})

function bodyListLabel(b: NoteBody, index: number): string {
  return firstBlockText(b.content) || `[${index + 1}]`
}

function cancelScheduledSave(): void {
  if (saveTimer !== null) {
    clearTimeout(saveTimer)
    saveTimer = null
  }
}

function folderOfBody(bodyId: string): string | null {
  const noteId = notesStore.bodies.find((b) => b.id === bodyId)?.note_id
  return notesStore.notes.find((n) => n.id === noteId)?.folder_id ?? null
}

function onAutosaveFailed(e: unknown): void {
  // N10: KHÔNG xóa nháp — keystroke còn trong đó. Báo lỗi thay vì chết câm mỗi 2s.
  console.warn('[BBQOne] Autosave failed:', e)
  notesStore.setDirty(true)
  notesStore.loadError = saveErrorLine = t(
    isRowMissingOnServerError(e) ? 'editor.deletedElsewhere' : isNetworkError(e) ? 'app.errorConnect' : 'editor.saveFailed',
  )
}

// ── QC1: nháp ────────────────────────────────────────────────────────────────────────────────────────────────────
// Popup có thể đóng bất cứ lúc nào, trước khi máy chủ kịp trả lời. Mọi chữ chưa lưu nằm trong chrome.storage.session và trên đĩa; mở lại thì áp nốt
// (composables/restoreNoteDrafts). Thư mục bảo mật / tài khoản mã hóa: nháp là bản mã; đang khóa thì không ghi.

type Seal = (text: string) => Promise<string>
function keepDraft(ref: DraftRef, folderId: string | null, fields: (seal: Seal) => Promise<Record<string, string>>): void {
  const at = new Date().toISOString()
  void saveNoteDraft(async () => {
    const seal = notesStore.sealerFor(folderId)
    return seal && { ...ref, folderId, at, ramOnly: !notesStore.plainMayStay(), ...(await fields(seal)) }
  })
}

function keepBodyDraft(id: string, content: string): void {
  const body = notesStore.bodies.find((b) => b.id === id)
  if (!body) return
  // R3: bản trong kho đã bị nơi khác thay trong lúc đang gõ → chữ này không viết tiếp từ bản đó, đừng ghi mốc của nó.
  const base = bodyBases.get(id)
  const seen: Record<string, string> = base === undefined || base === body.content ? { baselineUpdatedAt: body.updated_at } : {}
  keepDraft({ kind: 'body', noteId: body.note_id, bodyId: id }, folderOfBody(id), async (seal) => ({ content: await seal(content), ...seen }))
}

function keepTitleDraft(id: string, title: string): void {
  const note = notesStore.notes.find((n) => n.id === id)
  if (!note) return
  const base = titleBases.get(id) ?? note.title
  keepDraft({ kind: 'title', noteId: id }, note.folder_id, async (seal) => ({ title: await seal(title), base: await seal(base) }))
}

function keepNewDraft(d: Draft, title: string, content: string): void {
  keepDraft({ kind: 'new', noteId: d.noteId, bodyId: d.bodyId }, d.folderId, async (seal) => ({ title: await seal(title), content: await seal(content) }))
}
const dropNewDraft = (d: Draft): void => void clearNoteDraft({ kind: 'new', noteId: d.noteId })

/** Ghi nháp cho mọi thứ đang gõ dở. */
function writeDrafts(): void {
  if (letGo()) return
  draftTimer = stopTimer(draftTimer)
  if (draft && !draft.adopted) {
    if (titleBlank.value) dropNewDraft(draft)
    else keepNewDraft(draft, titleDraft.value.trim(), typedHtml())
    return
  }
  if (heldId && heldDirty && editor.value) keepBodyDraft(heldId, editor.value.getHTML())
  if (titleNoteId && titleTimer !== null && !titleBlank.value) keepTitleDraft(titleNoteId, titleDraft.value.trim())
}

/** Throttle ~300ms: draft luôn tươi hơn debounce-save 2s, đủ rẻ để chạy mỗi keystroke. */
function scheduleDraftWrite(): void {
  draftTimer ??= setTimeout(writeDrafts, 300)
}

const typedHtml = (): string => (editor.value && !editor.value.isEmpty ? editor.value.getHTML() : '')

/** Lưu = ghi nháp rồi mới xếp hàng gửi đi: cửa sổ đóng giữa chừng thì vẫn còn. */
function saveBody(id: string, content: string): Promise<void> {
  keepBodyDraft(id, content)
  return bodySaves.save(id, content)
}
function saveTitle(id: string, title: string): Promise<void> {
  keepTitleDraft(id, title)
  return titleSaves.save(id, title)
}

/** Khung soạn còn giữ chữ của nháp này? Không truyền gì = còn chữ nào chưa lưu được? */
function holds(ref?: DraftRef): boolean {
  letGo()
  if (!ref) return heldDirty || bodySaves.hasUnsaved() || titleSaves.hasUnsaved() || titleTimer !== null || (unsent !== null && !abandoned(unsent)) || (draft !== null && !titleBlank.value)
  if (ref.kind === 'body') return holdsBody(ref.bodyId!)
  if (ref.kind === 'title') return holdsTitle(ref.noteId)
  return draft?.noteId === ref.noteId || unsent?.noteId === ref.noteId || creatingIds.has(ref.noteId)
}

/** Y2: mọi chữ chưa lưu thuộc thư mục này (dạng đọc được, chỉ trong RAM) — store giữ hộ khi thư mục phải khóa vì bị đổi ở nơi khác. */
function typedIn(folderId: string): NoteDraft[] {
  const at = new Date().toISOString()
  const out: NoteDraft[] = []
  const bodyIds = new Set([...bodySaves.unsavedIds(), ...(heldId && heldDirty ? [heldId] : [])])
  for (const bodyId of bodyIds) {
    const noteId = notesStore.bodies.find((b) => b.id === bodyId)?.note_id
    const content = bodyId === heldId && heldDirty ? editor.value?.getHTML() : bodySaves.unsaved(bodyId)
    if (noteId && content !== undefined && folderOfBody(bodyId) === folderId) out.push({ kind: 'body', noteId, bodyId, content, base: bodyBases.get(bodyId), at })
  }
  const titleIds = new Set([...titleSaves.unsavedIds(), ...(titleNoteId && titleTimer !== null ? [titleNoteId] : [])])
  for (const noteId of titleIds) {
    const note = notesStore.notes.find((n) => n.id === noteId)
    const title = noteId === titleNoteId && titleTimer !== null ? titleDraft.value.trim() : titleSaves.unsaved(noteId)
    if (note?.folder_id === folderId && title) out.push({ kind: 'title', noteId, title, base: titleBases.get(noteId) ?? note.title, at })
  }
  for (const d of [draft, unsent]) {
    if (!d || d.adopted || d.folderId !== folderId) continue
    const typed = d.left ? { title: d.title, content: d.html } : { title: titleDraft.value.trim(), content: typedHtml() }
    if (typed.title) out.push({ kind: 'new', noteId: d.noteId, bodyId: d.bodyId, ...typed, at })
  }
  return out
}

function scheduleSave(): void {
  cancelScheduledSave()
  saveTimer = setTimeout(() => void saveHeld(), 2000)
}

/** Lưu chữ trong khung soạn vào ĐÚNG phần nó đang giữ. */
async function saveHeld(): Promise<void> {
  if (letGo()) return
  cancelScheduledSave()
  const ed = editor.value
  if (!ed || !heldId || !heldDirty) return
  heldDirty = false
  heldContent = ed.getHTML()
  await saveBody(heldId, heldContent)
}

/**
 * Đổi nội dung khung soạn: cất chữ đang giữ (lưu ở nền) rồi nạp ngay, không chờ mạng. Phần nào còn bản chưa lưu xong thì nạp bản đó.
 */
function loadIntoEditor(bodyId: string | null): void {
  void saveHeld()
  heldId = bodyId
  heldDirty = false
  const ed = editor.value
  if (!ed) return
  const unsaved = bodyId ? bodySaves.unsaved(bodyId) : undefined
  heldContent = unsaved ?? notesStore.bodies.find((b) => b.id === bodyId)?.content
  if (bodyId && unsaved === undefined) bodyBases.set(bodyId, heldContent ?? '')
  for (const id of [...bodyBases.keys()]) if (id !== bodyId && bodySaves.unsaved(id) === undefined) bodyBases.delete(id)
  // Q2: mở ghi chú không được đổi nội dung. Style lạ trong HTML cũ thì schema của khung soạn tự bỏ khi vẽ.
  // W1: nội dung còn là bản mã → để trống và không cho gõ; giải được thì watch ở dưới nạp lại.
  const sealed = isEncryptedEnvelope(heldContent ?? '')
  ed.setEditable(!sealed && !contentLocked.value && !caretAway, false)
  showContent(ed, sealed ? '' : heldContent || '<p></p>')
  notesStore.setDirty(false)
  keepDirtyFlag()
}

/** Thay nội dung + quên lịch sử hoàn tác: Ctrl+Z không được kéo chữ của ghi chú trước vào ghi chú này. */
function showContent(ed: Editor, html: string): void {
  ed.commands.setContent(html || '<p></p>', { emitUpdate: false })
  const history = ed.state.plugins.find((p) => (p as unknown as { key: string }).key.startsWith('history$'))
  if (!history) return
  ed.unregisterPlugin('history')
  ed.registerPlugin(history)
}

const editor = useEditor({
  // B1: cùng schema với bộ lọc HTML khi nạp file sao lưu (utils/noteEditorExtensions).
  extensions: noteEditorExtensions(),
  content: '<p></p>',
  editorProps: {
    attributes: {
      class: 'note-editor__prose',
    },
    /**
     * Ctrl+C: dùng đúng serializer của ProseMirror (giống hành vi copy nội bộ),
     * không dùng doc.textBetween + writeToClipboardEvent — vì textBetween khác chuẩn PM
     * (block separator, code block, v.v.) và writeToClipboardEvent còn gọi writeText async
     * có thể ghi đè clipboard / mất format.
     */
    handleDOMEvents: {
      paste(view: EditorView, event: Event): boolean {
        if (!(event instanceof ClipboardEvent)) return false
        return handleNoteEditorPaste(view, event)
      },
      copy(view: EditorView, event: Event): boolean {
        if (!(event instanceof ClipboardEvent)) return false
        const sel = view.state.selection
        if (sel.empty) return false
        const cd = event.clipboardData
        if (!cd) return false
        const { dom, text } = view.serializeForClipboard(sel.content())
        event.preventDefault()
        cd.clearData()
        cd.setData('text/plain', text)
        cd.setData('text/html', dom.innerHTML)
        return true
      },
    },
  },
  onUpdate: () => {
    heldDirty = true
    notesStore.setDirty(true)
    scheduleSave()
    scheduleDraftWrite()
  },
  onCreate: ({ editor: ed }) => {
    ed.registerPlugin(codeHighlightPlugin())
    loadIntoEditor(notesStore.activeBodyId)
  },
})

/** Lưu mọi thứ đang gõ (Ctrl+S, đóng popup, trước khi khóa) và chờ xong. */
async function flushSave(): Promise<void> {
  writeDrafts()
  if (draft) void createFrom(draft)
  void commitTitle()
  void saveHeld()
  await creating
  // Ghi chú vừa tạo xong: chờ khung soạn nhận nó rồi lưu nốt chữ gõ trong lúc tạo.
  await nextTick()
  void commitTitle()
  void saveHeld()
  await Promise.all([bodySaves.retry(), titleSaves.retry()])
}
notesStore.setEditorFlush(flushSave, holds, typedIn)

// ── U40: tên ghi chú ngay trong khung soạn; bấm ＋ → nhập tên → ghi chú mới được tạo ──────────────────────────────

/** Ghi chú đang tạo. `left` = người dùng chuyển đi trước khi tạo xong → `title` / `html` là chữ đã gõ lúc rời đi. */
interface Draft {
  /** Đúng object `notesStore.newNote` của lượt ＋ này. */
  source: unknown
  /** Id đặt từ lúc bấm ＋: gửi lại, giữ nháp, mở lại popup đều là cùng một ghi chú. */
  noteId: string
  bodyId: string
  folderId: string
  started: boolean
  adopted: boolean
  left: boolean
  title: string
  html: string
  /** QC10: phiên lúc bấm ＋ (notesStore.sessionMark). */
  session: number
}
/** QC10: người bắt đầu ghi chú này đã đăng xuất. Chữ đã gõ nằm trong nháp mang tên họ (trừ khi họ chọn bỏ lúc đăng xuất); ở đây không được in tên ghi chú ra, cũng không được tạo nó trong kho của người đến sau. */
const abandoned = (d: Draft): boolean => d.session !== notesStore.sessionMark()

/** Ngừng gõ tên chừng này (hoặc Enter, rời dòng tên) thì tạo → máy chủ thường nhận trọn tên trong một lượt. */
const CREATE_AFTER_MS = 800
const TITLE_SAVE_MS = 600

const titleRef = ref<HTMLInputElement | null>(null)
const titleDraft = ref('')
const titleError = ref('')
let draft: Draft | null = null
let titleNoteId: string | null = null
let titleFocused = false
let titleTimer: ReturnType<typeof setTimeout> | null = null
let createTimer: ReturnType<typeof setTimeout> | null = null
let adoptedBodyId: string | null = null
let focusAfterLoad = false
/** Lượt tạo đang chạy (flushSave chờ nó). */
let creating: Promise<void> = Promise.resolve()
const creatingIds = new Set<string>()
/** Tạo lỗi sau khi người dùng đã chuyển đi → giữ lại, bấm ＋ trong thư mục đó thì hiện lại để thử tiếp. */
let unsent: Draft | null = null

const titleBlank = computed(() => titleDraft.value.trim() === '')
/** Chưa có tên thì chưa gõ được nội dung — bấm vào là nhắc nhập tên. */
const contentLocked = computed(() => notesStore.newNote !== null && titleBlank.value)
/** Tên còn mã hóa (tài khoản / thư mục đang khóa) → không hiện, không cho sửa. */
const titleSealed = computed(() => isEncryptedEnvelope(notesStore.activeNote?.title ?? ''))

function stopTimer(t: ReturnType<typeof setTimeout> | null): null {
  if (t !== null) clearTimeout(t)
  return null
}

function requireTitle(): void {
  titleError.value = t('notes.titleRequired')
  titleRef.value?.focus()
}

/** Chuyển focus ngay trong phím đang bấm: lệnh focus của Tiptap chờ khung hình sau → gõ nhanh thì chữ lọt lại ô tên. */
function focusContent(): void {
  const ed = editor.value
  if (!ed) return
  caretAway = false
  ed.setEditable(true, false)
  ed.view.dom.focus()
  ed.commands.setTextSelection(1)
}

function createFrom(d: Draft): Promise<void> {
  const title = d.left ? d.title : titleDraft.value.trim()
  if (d.started || title === '') return creating
  d.started = true
  createTimer = stopTimer(createTimer)
  creating = createNow(d, title)
  return creating
}

async function createNow(d: Draft, title: string): Promise<void> {
  creatingIds.add(d.noteId)
  const rest: Promise<void>[] = []
  try {
    await notesStore.createNote(d.folderId, title, (created, body) => {
      if (d.left) {
        // Đã chuyển sang chỗ khác: cất nốt chữ vừa gõ vào đúng ghi chú mới. T5: ngay lúc nó hiện trong danh sách — bấm mở liền là thấy đủ chữ.
        if (d.title !== '' && d.title !== title) rest.push(saveTitle(created.id, d.title))
        if (d.html !== '') rest.push(saveBody(body.id, d.html))
        return false
      }
      d.adopted = true
      titleNoteId = created.id
      adoptedBodyId = body.id
      titleBases.set(created.id, created.title)
      if (titleDraft.value.trim() !== created.title) scheduleTitleSave()
      return true
    }, { note: d.noteId, body: d.bodyId })
    // Người đó đã đăng xuất: chữ gõ trong lúc tạo chưa được lưu vào đâu, chỉ còn trong nháp.
    if (!d.left || abandoned(d)) return
    dropNewDraft(d) // sau khi nháp của tên / nội dung đã xếp hàng ghi
    await Promise.all(rest)
  } catch (e) {
    d.started = false
    if (abandoned(d)) return
    console.error(e)
    if ((e as { code?: unknown } | null)?.code === '23505') {
      // Id này đã có trên máy chủ (lượt trước tạo dở mà gỡ không được) → lần thử sau dùng id mới.
      dropNewDraft(d)
      creatingIds.delete(d.noteId)
      d.noteId = crypto.randomUUID()
      d.bodyId = crypto.randomUUID()
    }
    if (d.left) {
      unsent = d
      notesStore.loadError = t('notes.createFailed', { title: d.title })
    } else {
      titleError.value =
        e instanceof Error && e.message === 'Folder locked' ? t('notes.folderLocked') : t('notes.createRetry')
    }
  } finally {
    creatingIds.delete(d.noteId)
    if (abandoned(d)) notesStore.freedDrafts++
  }
}

function startDraft(source: { folderId: string }): void {
  if (unsent && abandoned(unsent)) unsent = null
  draft = { source, noteId: crypto.randomUUID(), bodyId: crypto.randomUUID(), folderId: source.folderId, started: false, adopted: false, left: false, title: '', html: '', session: notesStore.sessionMark() }
  titleError.value = ''
  titleDraft.value = ''
  if (unsent?.folderId !== source.folderId) return
  draft.noteId = unsent.noteId
  draft.bodyId = unsent.bodyId
  titleDraft.value = unsent.title
  if (editor.value && unsent.html) showContent(editor.value, unsent.html)
  unsent = null
}

/** Rời dòng tên (chọn ghi chú khác, đổi thư mục, bấm ＋ lần nữa): có tên thì vẫn tạo ở nền, chưa có tên thì bỏ. */
function leaveDraft(d: Draft): void {
  createTimer = stopTimer(createTimer)
  if (abandoned(d)) {
    titleDraft.value = ''
    loadIntoEditor(null)
    return
  }
  d.left = true
  d.title = titleDraft.value.trim()
  d.html = typedHtml()
  if (d.title === '') dropNewDraft(d)
  else keepNewDraft(d, d.title, d.html)
  void createFrom(d)
  titleDraft.value = ''
  loadIntoEditor(null)
}

function showTitle(): void {
  const id = titleNoteId
  const stored = notesStore.activeNote?.title ?? ''
  titleDraft.value = !id || titleSealed.value ? '' : (titleSaves.unsaved(id) ?? stored)
  if (id && titleSaves.unsaved(id) === undefined) titleBases.set(id, stored)
  for (const other of [...titleBases.keys()]) if (other !== id && titleSaves.unsaved(other) === undefined) titleBases.delete(other)
}

/**
 * T1 (QC11): con trỏ còn trong khung soạn mà ghi chú đổi thì không phải do người dùng chọn (bấm ở đâu thì con trỏ đã rời tới đó): thư mục vừa bị xóa ở máy khác, danh sách tự mở ghi chú
 * khác. Nhả con trỏ ra, không thì chữ đang gõ liền tay rơi vào ghi chú kia — chữ của thư mục bảo mật cũng vậy, rồi được gửi đi ở dạng đọc được.
 * Chỉ nhả thôi chưa đủ: vùng chọn còn nằm trong khung thì phím kế tiếp làm Chrome tự đưa con trỏ trở lại. Nên khung không nhận chữ tới khi người dùng bấm chuột hoặc phím Tab.
 */
function leaveCaret(next: string | null): void {
  if (next === heldId || next === adoptedBodyId || focusAfterLoad || !(editor.value?.isFocused || titleFocused)) return
  caretAway = true
  editor.value?.setEditable(false, false)
  editor.value?.view.dom.blur()
  titleRef.value?.blur()
  window.getSelection()?.removeAllRanges()
}
function onUserMoves(e: Event): void {
  if (!caretAway || (e instanceof KeyboardEvent && e.key !== 'Tab')) return
  caretAway = false
  editor.value?.setEditable(!contentLocked.value && !isEncryptedEnvelope(heldContent ?? ''), false)
}

/** Một chỗ duy nhất phản ứng khi lựa chọn đổi: rời dòng tên → đổi tên hiển thị → đổi nội dung → mở dòng tên mới. */
watch([() => notesStore.newNote, () => notesStore.activeNoteId, () => notesStore.activeBodyId], () => {
  letGo()
  const { newNote, activeNoteId, activeBodyId } = notesStore
  let justCreated: Draft | null = null
  if (draft && newNote !== draft.source) {
    const d = draft
    draft = null
    if (d.adopted) justCreated = d
    else leaveDraft(d)
  }
  if (!newNote && !justCreated) leaveCaret(activeBodyId)
  if (activeNoteId !== titleNoteId) {
    void commitTitle()
    titleNoteId = activeNoteId
    titleError.value = ''
    showTitle()
  }
  if (activeBodyId !== null && activeBodyId === adoptedBodyId) {
    // Ghi chú vừa tạo từ dòng tên: giữ chữ đã gõ trong lúc chờ máy chủ, không nạp nội dung rỗng đè lên.
    adoptedBodyId = null
    heldId = activeBodyId
    bodyBases.set(activeBodyId, notesStore.activeBody?.content ?? '')
    if (editor.value && !editor.value.isEmpty) {
      heldDirty = true
      keepDirtyFlag()
      scheduleSave()
    }
  } else if (activeBodyId !== heldId) {
    loadIntoEditor(activeBodyId)
    if (focusAfterLoad) void nextTick(focusContent)
    focusAfterLoad = false
  }
  if (justCreated) {
    // Nháp "ghi chú mới" đổi thành nháp tên + nội dung của ghi chú vừa có — ghi hai cái kia trước, xóa cái này sau.
    writeDrafts()
    dropNewDraft(justCreated)
  }
  if (newNote && !draft) startDraft(newNote)
})

/**
 * Nội dung phần đang mở bị đổi từ nơi khác (khôi phục nháp C8.1 lúc mở app, đồng bộ từ máy khác) mà ở đây chưa gõ gì → nạp lại. Không
 * nạp lại thì lần gõ kế tiếp ghi bản cũ đè lên bản mới.
 */
watch(
  () => notesStore.activeBody?.content,
  (content) => {
    const id = notesStore.activeBodyId
    if (content === undefined || !id || id !== heldId || heldDirty || content === heldContent) return
    if (bodySaves.unsaved(id) !== undefined || isEncryptedEnvelope(content)) return
    if (editor.value?.getHTML() === content) {
      heldContent = content
      bodyBases.set(id, content)
    } else loadIntoEditor(id)
  },
)

/** Tên đổi từ nơi khác (đổi trong danh sách, đồng bộ) → hiện theo; đang gõ thì không đụng. */
watch(
  () => notesStore.activeNote?.title,
  () => {
    if (!draft && !titleFocused && titleTimer === null) showTitle()
  },
)

/** Sau khi vẽ xong: lần ＋ đầu tiên dòng tên vừa mới được dựng (trước đó là khung "Chọn một ghi chú"). */
watch(
  () => notesStore.newNote,
  (cur) => {
    if (cur) titleRef.value?.focus()
  },
  { flush: 'post' },
)

/** Thư mục vừa khóa → quên mọi bản rõ còn treo của nó (chưa lưu được thì cũng không giữ). */
watch(
  () => foldersStore.folders.filter((f) => secureStore.isFolderLocked(f.id)).map((f) => f.id).join(),
  (ids, before) => {
    for (const id of ids.split(',')) if (id && !before.includes(id)) notesStore.setAsideTyped(id)
    const locked = (folderId: string | null): boolean => !!folderId && secureStore.isFolderLocked(folderId)
    bodySaves.forget((id) => locked(folderOfBody(id)))
    titleSaves.forget((id) => locked(notesStore.notes.find((n) => n.id === id)?.folder_id ?? null))
    if (locked(unsent?.folderId ?? null)) unsent = null
  },
)

/** Thư mục bị khóa / xóa giữa lúc nhập → bỏ hẳn, không giữ bản rõ và không ghi xuống đâu. */
watch(
  () => {
    const id = notesStore.newNote?.folderId
    return !!id && (secureStore.isFolderLocked(id) || !foldersStore.folders.some((f) => f.id === id))
  },
  (gone) => {
    if (!gone) return
    if (draft) notesStore.setAsideTyped(draft.folderId)
    draft = null
    createTimer = stopTimer(createTimer)
    titleDraft.value = ''
    loadIntoEditor(null)
    notesStore.selectNote(null)
  },
)

watch(contentLocked, (locked) => editor.value?.setEditable(!locked && !caretAway, false))

function scheduleTitleSave(): void {
  titleTimer = stopTimer(titleTimer)
  titleTimer = setTimeout(() => void commitTitle(), TITLE_SAVE_MS)
}

async function commitTitle(): Promise<void> {
  if (letGo()) return
  if (titleTimer === null) return
  titleTimer = stopTimer(titleTimer)
  const id = titleNoteId
  const title = titleDraft.value.trim()
  const saved = id ? (titleSaves.unsaved(id) ?? notesStore.notes.find((n) => n.id === id)?.title) : undefined
  if (id && (title === '' || title === saved) && !holdsTitle(id)) void clearNoteDraft({ kind: 'title', noteId: id })
  if (!id || saved === undefined || title === '' || title === saved) return
  await saveTitle(id, title)
}

function onTitleInput(e: Event): void {
  titleDraft.value = (e.target as HTMLInputElement).value
  titleError.value = ''
  scheduleDraftWrite()
  if (!draft) {
    scheduleTitleSave()
    return
  }
  createTimer = stopTimer(createTimer)
  if (titleBlank.value || draft.started) return
  createTimer = setTimeout(() => {
    createTimer = null
    if (draft) void createFrom(draft)
  }, CREATE_AFTER_MS)
}

function onTitleBlur(): void {
  titleFocused = false
  if (draft) {
    void createFrom(draft)
    return
  }
  void commitTitle()
  // Tên là bắt buộc: xóa trắng rồi bỏ đi → hiện lại tên cũ.
  if (titleBlank.value) showTitle()
  titleError.value = ''
}

/** Enter / ↓ ở dòng tên → xuống ô nội dung. Ghi chú cũ chưa có tên thì vẫn cho đi tiếp. */
function onTitleKeydown(e: KeyboardEvent): void {
  if (e.isComposing || (e.key !== 'Enter' && e.key !== 'ArrowDown')) return
  e.preventDefault()
  if (titleBlank.value && (draft || notesStore.activeNote?.title.trim())) {
    requireTitle()
    return
  }
  if (draft) void createFrom(draft)
  else void commitTitle()
  focusContent()
}

function onContentMousedown(e: MouseEvent): void {
  if (!contentLocked.value) return
  e.preventDefault()
  requireTitle()
}

function onPopupHideFlush(): void {
  void flushSave()
}

function onVisibilityChangeFlush(): void {
  if (document.visibilityState === 'hidden') onPopupHideFlush()
}

onMounted(() => {
  window.addEventListener('pagehide', onPopupHideFlush)
  window.addEventListener('pointerdown', onUserMoves, true)
  window.addEventListener('keydown', onUserMoves, true)
  document.addEventListener('visibilitychange', onVisibilityChangeFlush)
})

async function copyBodyToClipboard(): Promise<void> {
  const ed = editor.value
  if (!ed) return
  const plain = ed.getText({ blockSeparator: '\n' })
  const ok = await copyTextToClipboard(plain)
  if (!ok) {
    console.warn('[BBQOne] Không ghi được clipboard — kiểm tra tab đang active có cho phép script không.')
    return
  }
  copyFeedback.value = true
  if (copyFeedbackTimer !== null) clearTimeout(copyFeedbackTimer)
  copyFeedbackTimer = setTimeout(() => {
    copyFeedback.value = false
    copyFeedbackTimer = null
  }, 1600)
}

function onSelectBodyTab(bodyId: string): void {
  const nid = notesStore.activeNoteId
  if (!nid) return
  notesStore.selectNote(nid, bodyId)
}

async function onAddBody(): Promise<void> {
  const nid = notesStore.activeNoteId
  if (!nid) return
  // U40: phần đang mở còn trống → gõ luôn vào đó, không thêm phần rỗng nữa.
  if (bodiesForEditor.value.length > 0 && editor.value?.isEmpty) {
    focusContent()
    return
  }
  focusAfterLoad = true
  try {
    await notesStore.createBodyForNote(nid)
  } catch (e) {
    focusAfterLoad = false
    console.error(e)
  }
}

async function onDeleteBody(bodyId: string, e: MouseEvent): Promise<void> {
  e.stopPropagation()
  try {
    await notesStore.deleteBody(bodyId)
  } catch (err) {
    console.error(err)
  }
}

defineExpose({ flushSave })

onBeforeUnmount(() => {
  window.removeEventListener('pagehide', onPopupHideFlush)
  window.removeEventListener('pointerdown', onUserMoves, true)
  window.removeEventListener('keydown', onUserMoves, true)
  document.removeEventListener('visibilitychange', onVisibilityChangeFlush)
  writeDrafts()
  cancelScheduledSave()
  retryTimer = stopTimer(retryTimer)
  createTimer = stopTimer(createTimer)
  void commitTitle()
  void saveHeld()
  notesStore.setEditorFlush(null)
  if (copyFeedbackTimer !== null) {
    clearTimeout(copyFeedbackTimer)
    copyFeedbackTimer = null
  }
})
</script>

<template>
  <div class="note-editor">
    <template v-if="!notesStore.activeNote && !notesStore.newNote">
      <EmptyState icon="notes" :title="t('editor.noNoteSelected')" :hint="t('editor.emptyHint')" />
    </template>
    <template v-else-if="!notesStore.newNote && bodiesForEditor.length === 0">
      <p class="note-editor__empty retro-empty">
        {{ t('editor.noBody') }}
      </p>
      <button type="button" class="ds-text-action note-editor__add-first" @click="onAddBody">
        {{ t('editor.addFirstBody') }}
      </button>
    </template>
    <template v-else>
      <!-- U40: tên ghi chú là dòng chữ lớn (như hộp sự kiện U37) + icon trong suốt (U11). -->
      <div class="note-editor__title-row" :class="{ 'note-editor__title-row--error': titleError }">
        <input
          ref="titleRef"
          class="note-editor__title"
          type="text"
          :value="titleDraft"
          :placeholder="titleSealed ? '' : t('notes.title')"
          :aria-label="t('notes.title')"
          :aria-invalid="titleError !== ''"
          aria-required="true"
          autocomplete="off"
          :disabled="titleSealed"
          @input="onTitleInput"
          @focus="titleFocused = true"
          @blur="onTitleBlur"
          @keydown="onTitleKeydown"
        />
        <span v-if="copyFeedback" class="note-editor__copied" role="status">{{ t('editor.copied') }}</span>
        <button
          type="button"
          class="ds-icon-action ds-icon-action--accent"
          :aria-label="t('editor.addBodyTitle')"
          :title="t('editor.addBodyTitle')"
          :disabled="!notesStore.activeNoteId"
          @click="onAddBody"
        >
          <AppIcon name="plus" :size="17" />
        </button>
        <button
          type="button"
          class="ds-icon-action note-editor__copy"
          :title="t('editor.copyTitle')"
          :disabled="!notesStore.activeNoteId"
          :aria-label="t('editor.copyAriaLabel')"
          @click="copyBodyToClipboard"
        >
          <AppIcon name="copy" :size="15" />
        </button>
      </div>
      <p v-if="titleError" class="note-editor__title-error" role="alert">{{ titleError }}</p>

      <!-- U40: một phần nội dung thì không cần danh sách phần. -->
      <div
        v-if="bodiesForEditor.length > 1"
        class="note-editor__tabs"
        role="tablist"
        :aria-label="t('editor.bodiesTablist')"
      >
        <div
          v-for="(b, i) in bodiesForEditor"
          :key="b.id"
          class="note-editor__tab ds-row"
          :class="{
            'note-editor__tab--active ds-row--selected': notesStore.activeBodyId === b.id,
          }"
        >
          <button
            type="button"
            class="note-editor__tab-main"
            role="tab"
            :aria-selected="notesStore.activeBodyId === b.id"
            @click="onSelectBodyTab(b.id)"
          >
            {{ bodyListLabel(b, i) }}
          </button>
          <button
            type="button"
            class="ds-icon-action ds-icon-action--danger note-editor__tab-del"
            :aria-label="t('editor.deleteBodyTitle')"
            :title="t('editor.deleteBodyTitle')"
            @click="onDeleteBody(b.id, $event)"
          >
            <AppIcon name="trash" :size="14" />
          </button>
        </div>
      </div>

      <template v-if="notesStore.activeBody || notesStore.newNote">
        <div
          class="note-editor__body"
          :style="{ '--placeholder': JSON.stringify(t('editor.contentPlaceholder')) }"
          @mousedown="onContentMousedown"
        >
          <EditorContent v-if="editor" :editor="editor" />
        </div>
      </template>
    </template>
  </div>
</template>

<style scoped>
.note-editor {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-height: 0;
  flex: 1 1 auto;
  padding: 10px 12px 12px 6px;
  background: var(--bg-primary);
}

.note-editor__empty {
  margin: 0;
  padding: 14px 0 0 10px;
}

.note-editor__add-first {
  align-self: flex-start;
  margin-left: 4px;
}

/* U40: cùng kiểu dòng tên của hộp sự kiện — vạch mảnh, focus thì vạch màu nhấn. */
.note-editor__title-row {
  display: flex;
  align-items: center;
  flex: 0 0 auto;
  gap: 2px;
  margin: 0 0 4px 6px;
  box-shadow: inset 0 -1px 0 var(--border);
  transition: box-shadow 0.12s linear;
}

.note-editor__title-row:has(.note-editor__title:focus) {
  box-shadow: inset 0 -2px 0 var(--focus-ring);
}

.note-editor__title-row--error,
.note-editor__title-row--error:has(.note-editor__title:focus) {
  box-shadow: inset 0 -2px 0 var(--danger);
}

.note-editor__title {
  flex: 1 1 auto;
  min-width: 0;
  padding: 4px 0 9px 2px;
  border: none;
  outline: none;
  background: transparent;
  color: var(--text-primary);
  caret-color: var(--accent);
  font: inherit;
  font-size: 18px;
  font-weight: 600;
  letter-spacing: -0.01em;
  text-overflow: ellipsis;
}

.note-editor__title::placeholder {
  color: var(--text-muted);
  font-weight: 500;
}

.note-editor__title-error {
  margin: 0 0 2px 8px;
  font-size: 12px;
  color: var(--danger);
}

.note-editor__copied {
  font-size: 11px;
  font-weight: 600;
  color: var(--success);
}

/* U11: danh sách section = dòng phẳng (ds-row), × chỉ hiện khi rê chuột / đang chọn. */
.note-editor__tabs {
  display: flex;
  flex-direction: column;
  gap: 2px;
  flex: 0 0 auto;
  max-height: min(40vh, 200px);
  overflow-y: auto;
}

.note-editor__tab {
  display: flex;
  align-items: center;
  gap: 2px;
  padding-right: 2px;
}

.note-editor__tab-main {
  flex: 1 1 auto;
  min-width: 0;
  margin: 0;
  padding: 7px 10px 7px 12px;
  border: none;
  border-radius: var(--radius-md);
  background: transparent;
  color: var(--text-secondary);
  font-family: inherit;
  font-size: var(--font-size-xs);
  text-align: left;
  cursor: pointer;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.note-editor__tab-main:hover {
  color: var(--text-primary);
}

.note-editor__tab--active .note-editor__tab-main {
  color: var(--text-primary);
  font-weight: 600;
}

.note-editor__tab-main:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}

.note-editor__tab-del {
  width: 24px;
  height: 24px;
  opacity: 0;
}

.note-editor__tab:hover .note-editor__tab-del,
.note-editor__tab--active .note-editor__tab-del,
.note-editor__tab-del:focus-visible {
  opacity: 1;
}

.note-editor__body {
  flex: 1 1 0;
  min-height: 0;
  margin-left: 6px;
  overflow-y: auto;
  overflow-x: hidden;
}

/* U40: tấm soạn cao hết khung — bấm chỗ nào cũng gõ được; chữ mờ khi còn trống. */
.note-editor__body > :deep(div) {
  height: 100%;
}

.note-editor__body :deep(.note-editor__prose:has(> p:only-child > br:only-child)::before) {
  content: var(--placeholder);
  position: absolute;
  color: var(--text-muted);
  pointer-events: none;
}

/* Tấm soạn thảo: một bề mặt duy nhất (bo 16, viền mảnh) — như thân bảng popover. */
.note-editor__body :deep(.note-editor__prose) {
  outline: none;
  position: relative;
  min-height: 100%;
  box-sizing: border-box;
  padding: 14px 16px;
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  background: var(--bg-panel);
  color: var(--text-primary);
  font-family: inherit;
  font-size: var(--font-size-base);
}

.note-editor__body :deep(.note-editor__prose p) {
  margin: 0 0 0.6em;
}

.note-editor__body :deep(.retro-code-block) {
  margin: 0.6em 0;
  padding: 8px 10px;
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  background: var(--bg-panel);
  color: var(--accent);
  font-family: var(--font-mono, inherit);
  font-size: var(--font-size-sm);
  overflow-x: auto;
}
</style>
