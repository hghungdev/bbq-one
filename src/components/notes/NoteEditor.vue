<script setup lang="ts">
import { useEditor, EditorContent } from '@tiptap/vue-3'
import { noteEditorExtensions } from '@/utils/noteEditorExtensions'
import type { Editor } from '@tiptap/core'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import AppIcon from '@/components/ui/AppIcon.vue'
import EmptyState from '@/components/ui/EmptyState.vue'
import { clearNoteDraft, saveNoteDraft } from '@/services/noteDraft.service'
import { isRowMissingOnServerError } from '@/utils/syncConflict'
import { useFoldersStore } from '@/stores/folders'
import { useNotesStore } from '@/stores/notes'
import { useSecureFolderStore } from '@/stores/secureFolder'
import { useLangStore } from '@/stores/uiLang'
import type { NoteBody } from '@/types'
import { codeHighlightPlugin } from '@/utils/codeHighlightPlugin'
import { copyTextToClipboard } from '@/utils/clipboard'
import { isEncryptedEnvelope } from '@/utils/secureCrypto'
import type { EditorView } from '@tiptap/pm/view'
import { firstBlockText } from '@/utils/text'
import {
  handleNoteEditorPaste,
  noteHtmlNeedsPlainSanitize,
  sanitizeHtmlToNoteContent,
} from '@/utils/pastePlainText'

const notesStore = useNotesStore()
const foldersStore = useFoldersStore()
const secureStore = useSecureFolderStore()
const { t } = useLangStore()
const copyFeedback = ref(false)
let copyFeedbackTimer: ReturnType<typeof setTimeout> | null = null

let saveTimer: ReturnType<typeof setTimeout> | null = null
let draftTimer: ReturnType<typeof setTimeout> | null = null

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

function isSecureActiveNote(): boolean {
  const nid = notesStore.activeNoteId
  const note = nid ? notesStore.notes.find((n) => n.id === nid) : null
  const folder = note?.folder_id
    ? foldersStore.folders.find((f) => f.id === note.folder_id)
    : null
  return !!folder?.is_secure
}

function onAutosaveFailed(e: unknown): void {
  // N10: KHÔNG clearNoteDraft — keystroke còn trong draft. Báo lỗi thay vì chết câm mỗi 2s.
  console.warn('[BBQOne] Autosave failed:', e)
  notesStore.setDirty(true)
  notesStore.loadError = isRowMissingOnServerError(e)
    ? 'Note was deleted on another device — your latest text is kept in the draft.'
    : e instanceof Error
      ? e.message
      : 'Autosave failed'
}

/** Throttle ~300ms: draft luôn tươi hơn debounce-save 2s, đủ rẻ để chạy mỗi keystroke. */
function scheduleDraftWrite(): void {
  if (draftTimer !== null) return
  draftTimer = setTimeout(() => {
    draftTimer = null
    const id = notesStore.activeBodyId
    const ed = editor.value
    if (!id || !ed || !notesStore.isDirty) return
    if (isSecureActiveNote()) return
    void saveNoteDraft({
      bodyId: id,
      noteId: notesStore.activeNoteId ?? '',
      content: ed.getHTML(),
      at: new Date().toISOString(),
      baselineUpdatedAt: notesStore.activeBody?.updated_at,
    })
  }, 300)
}

function scheduleSave(): void {
  cancelScheduledSave()
  const runBodyId = notesStore.activeBodyId
  saveTimer = setTimeout(async () => {
    saveTimer = null
    if (!runBodyId || notesStore.activeBodyId !== runBodyId) return
    const ed = editor.value
    if (!ed) return
    try {
      await notesStore.updateBody(runBodyId, {
        content: ed.getHTML(),
      })
      void clearNoteDraft()
    } catch (e) {
      onAutosaveFailed(e)
    }
  }, 2000)
}

function applyBody(ed: Editor, body: NoteBody | null): void {
  if (!body) {
    ed.commands.setContent('<p></p>', { emitUpdate: false })
    notesStore.setDirty(false)
    return
  }
  const raw = body.content || '<p></p>'
  const needsSanitize = noteHtmlNeedsPlainSanitize(raw)
  const content = needsSanitize ? sanitizeHtmlToNoteContent(raw) : raw
  ed.commands.setContent(content || '<p></p>', { emitUpdate: false })
  if (needsSanitize) {
    notesStore.setDirty(true)
    scheduleSave()
  } else {
    notesStore.setDirty(false)
  }
}

/** U40: đếm lần gõ — lưu xong một ghi chú KHÁC không được xóa dấu "chưa lưu" của chữ vừa gõ ở đây. */
let typedSeq = 0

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
    typedSeq++
    notesStore.setDirty(true)
    scheduleSave()
    scheduleDraftWrite()
  },
  onCreate: ({ editor: ed }) => {
    ed.registerPlugin(codeHighlightPlugin())
    const body = notesStore.activeBody
    applyBody(ed, body)
  },
})

watch(
  () => notesStore.activeBodyId,
  async (newId, oldId) => {
    await nextTick()
    const ed = editor.value
    // U40: ghi chú vừa tạo từ dòng tên — giữ chữ đã gõ trong lúc chờ máy chủ, không nạp body rỗng đè lên.
    if (newId && newId === adoptedBodyId) {
      adoptedBodyId = null
      if (ed && !ed.isEmpty) {
        notesStore.setDirty(true)
        scheduleSave()
        scheduleDraftWrite()
      }
      return
    }
    // U40: đã cất + lưu ở stashOpenBody — khung soạn lúc này trống, lưu lần nữa là xóa mất nội dung cũ.
    const stashed = oldId !== null && oldId === stashedBodyId
    if (stashed) stashedBodyId = null
    if (!newId && notesStore.newNote) return
    if (oldId && !stashed && ed && notesStore.isDirty) {
      try {
        await notesStore.updateBody(oldId, {
          content: ed.getHTML(),
        })
        void clearNoteDraft()
      } catch (e) {
        onAutosaveFailed(e)
      }
    }
    if (!ed) return
    const body = newId
      ? notesStore.bodies.find((b) => b.id === newId) ?? null
      : null
    applyBody(ed, body)
    if (focusAfterApply) {
      focusAfterApply = false
      await nextTick()
      focusContent()
    }
  },
)

async function flushSave(): Promise<void> {
  if (draft) void createFrom(draft)
  void commitTitle()
  cancelScheduledSave()
  const id = notesStore.activeBodyId
  const ed = editor.value
  if (!id || !ed || !notesStore.isDirty) return
  try {
    await notesStore.updateBody(id, {
      content: ed.getHTML(),
    })
    void clearNoteDraft()
  } catch (e) {
    onAutosaveFailed(e)
  }
}

// ── U40: tên ghi chú ngay trong khung soạn; bấm ＋ → nhập tên → ghi chú mới được tạo ──────────────────────────────

/** Ghi chú đang tạo. `left` = người dùng chuyển đi trước khi tạo xong → `title` / `html` là chữ đã gõ lúc rời đi. */
interface Draft {
  folderId: string
  started: boolean
  adopted: boolean
  left: boolean
  title: string
  html: string
}

/** Tạo sớm từ vài chữ đầu (không đợi Enter) → gõ xong tên thì máy chủ thường đã xong; phần tên còn lại lưu sau. */
const CREATE_AFTER_MS = 400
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
let stashedBodyId: string | null = null
let focusAfterApply = false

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
  ed.setEditable(true, false)
  ed.view.dom.focus()
  ed.commands.setTextSelection(1)
}

async function createFrom(d: Draft): Promise<void> {
  const title = d.left ? d.title : titleDraft.value.trim()
  if (d.started || title === '') return
  d.started = true
  createTimer = stopTimer(createTimer)
  try {
    const note = await notesStore.createNote(d.folderId, title, (created, body) => {
      if (d.left) return false
      d.adopted = true
      titleNoteId = created.id
      adoptedBodyId = body.id
      if (titleDraft.value.trim() !== created.title) scheduleTitleSave()
      return true
    })
    if (d.left) await saveLeft(d, note.id, title)
  } catch (e) {
    d.started = false
    if (d === draft) {
      titleError.value =
        e instanceof Error && e.message === 'Folder locked'
          ? t('notes.folderLocked')
          : e instanceof Error ? e.message : t('common.operationFailed')
      console.error(e)
    } else {
      onAutosaveFailed(e)
    }
  }
}

/** Ghi chú tạo xong khi người dùng đã chuyển sang chỗ khác → cất nốt chữ vừa gõ vào đúng ghi chú đó. */
async function saveLeft(d: Draft, noteId: string, savedTitle: string): Promise<void> {
  const bodyId = notesStore.bodiesForNote(noteId)[0]?.id
  try {
    await saveAside(async () => {
      if (d.title !== '' && d.title !== savedTitle) await notesStore.updateNote(noteId, { title: d.title })
      if (d.html !== '' && bodyId) await notesStore.updateBody(bodyId, { content: d.html })
    })
  } catch (e) {
    onAutosaveFailed(e)
  }
}

/** Rời dòng tên (chọn ghi chú khác, đổi thư mục, bấm ＋ lần nữa): có tên thì vẫn tạo ở nền, chưa có tên thì bỏ. */
function leaveDraft(): void {
  const d = draft
  draft = null
  createTimer = stopTimer(createTimer)
  if (!d || d.adopted) return
  d.left = true
  d.title = titleDraft.value.trim()
  d.html = editor.value && !editor.value.isEmpty ? editor.value.getHTML() : ''
  void createFrom(d)
}

/** Lưu nội dung ghi chú đang mở rồi dọn trống khung soạn cho ghi chú mới — không chờ mạng. */
function stashOpenBody(): void {
  const ed = editor.value
  const id = notesStore.activeBodyId
  cancelScheduledSave()
  if (!ed) return
  const html = ed.getHTML()
  const dirty = notesStore.isDirty
  applyBody(ed, null)
  stashedBodyId = id
  if (id && dirty) void saveStashed(id, html)
}

async function saveStashed(id: string, html: string): Promise<void> {
  try {
    await saveAside(() => notesStore.updateBody(id, { content: html }))
    if (notesStore.newNote) void clearNoteDraft()
  } catch (e) {
    onAutosaveFailed(e)
  }
}

/** Lưu một ghi chú KHÔNG phải cái đang mở: `updateBody` xóa dấu "chưa lưu" chung → trả lại nếu ở đây còn chữ chưa lưu. */
async function saveAside(run: () => Promise<void>): Promise<void> {
  const seq = typedSeq
  const wasDirty = notesStore.isDirty
  await run()
  if (wasDirty || typedSeq !== seq) notesStore.setDirty(true)
}

watch(
  () => notesStore.newNote,
  (cur) => {
    const adopted = draft?.adopted === true
    leaveDraft()
    if (adopted) return
    if (!cur) {
      if (editor.value) applyBody(editor.value, null)
      return
    }
    void commitTitle()
    stashOpenBody()
    draft = { folderId: cur.folderId, started: false, adopted: false, left: false, title: '', html: '' }
    titleNoteId = null
    titleDraft.value = ''
    titleError.value = ''
  },
  { flush: 'sync' },
)

/** Sau khi vẽ xong: lần ＋ đầu tiên dòng tên vừa mới được dựng (trước đó là khung "Chọn một ghi chú"). */
watch(
  () => notesStore.newNote,
  (cur) => {
    if (cur) titleRef.value?.focus()
  },
  { flush: 'post' },
)

/** Thư mục bị khóa / xóa giữa lúc nhập → bỏ hẳn, không giữ bản rõ và không ghi xuống đâu. */
watch(
  () => {
    const id = notesStore.newNote?.folderId
    return !!id && (secureStore.isFolderLocked(id) || !foldersStore.folders.some((f) => f.id === id))
  },
  (gone) => {
    if (!gone) return
    draft = null
    createTimer = stopTimer(createTimer)
    titleDraft.value = ''
    notesStore.selectNote(null)
  },
)

watch(
  () => [notesStore.activeNoteId, notesStore.activeNote?.title ?? ''] as const,
  ([id, title]) => {
    if (id !== titleNoteId) {
      if (!id) return
      void commitTitle()
      titleNoteId = id
      titleError.value = ''
      titleDraft.value = titleSealed.value ? '' : title
      return
    }
    // Cùng ghi chú: đang gõ thì không đụng (lưu xong bản đã bỏ khoảng trắng cuối không được ghi đè chữ đang gõ).
    if (!titleFocused && titleTimer === null) titleDraft.value = titleSealed.value ? '' : title
  },
  { immediate: true },
)

watch(contentLocked, (locked) => editor.value?.setEditable(!locked, false))

function scheduleTitleSave(): void {
  titleTimer = stopTimer(titleTimer)
  titleTimer = setTimeout(() => void commitTitle(), TITLE_SAVE_MS)
}

async function commitTitle(): Promise<void> {
  if (titleTimer === null) return
  titleTimer = stopTimer(titleTimer)
  const id = titleNoteId
  const title = titleDraft.value.trim()
  const note = id ? notesStore.notes.find((n) => n.id === id) : null
  if (!note || title === '' || title === note.title) return
  try {
    await notesStore.updateNote(note.id, { title })
  } catch (e) {
    onAutosaveFailed(e)
  }
}

function onTitleInput(e: Event): void {
  titleDraft.value = (e.target as HTMLInputElement).value
  titleError.value = ''
  if (!draft) {
    scheduleTitleSave()
    return
  }
  if (titleBlank.value || draft.started || createTimer !== null) return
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
  if (titleBlank.value && !titleSealed.value) titleDraft.value = notesStore.activeNote?.title ?? ''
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
  focusAfterApply = true
  try {
    await notesStore.createBodyForNote(nid)
  } catch (e) {
    focusAfterApply = false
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
  document.removeEventListener('visibilitychange', onVisibilityChangeFlush)
  cancelScheduledSave()
  createTimer = stopTimer(createTimer)
  void commitTitle()
  if (draftTimer !== null) {
    clearTimeout(draftTimer)
    draftTimer = null
  }
  const id = notesStore.activeBodyId
  if (id && editor.value && notesStore.isDirty) {
    void notesStore.updateBody(id, {
      content: editor.value.getHTML(),
    })
  }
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
