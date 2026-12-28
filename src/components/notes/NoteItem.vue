<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import ListItemSettingsMenu from '@/components/ui/ListItemSettingsMenu.vue'
import RetroInput from '@/components/ui/RetroInput.vue'
import { formatListUpdatedAt } from '@/utils/date'
import {
  firstLinePreview,
  highlightQueryHtml,
  noteListLabel,
  plainTextFromHtml,
  searchBodySnippetPlain,
} from '@/utils/text'
import { useFoldersStore } from '@/stores/folders'
import { useNotesStore } from '@/stores/notes'
import { useSecureFolderStore } from '@/stores/secureFolder'
import { useAccountCryptoStore } from '@/stores/accountCrypto'
import { useLangStore } from '@/stores/uiLang'
import type { Note, NoteBody } from '@/types'
import { isEncryptedEnvelope } from '@/utils/secureCrypto'

const NO_BODIES: readonly NoteBody[] = []

const props = defineProps<{
  note: Note
  selected: boolean
  renaming: boolean
  /** Search global: hiện `Folder > note` thay vì chỉ tên note. */
  showFolderPath?: boolean
  highlightQuery?: string
  /** Ẩn nút xóa trên list kết quả search (giống bookmark global search). */
  hideDelete?: boolean
}>()

const emit = defineEmits<{
  delete: [id: string]
  move: [id: string]
  'request-rename': [id: string]
  'rename-done': []
}>()

const notes = useNotesStore()
const folders = useFoldersStore()
const { t } = useLangStore()

const secure = useSecureFolderStore()
/** W1: khóa thư mục đúng mà vẫn không giải được → nói rõ, không mở vào khung soạn. */
const unreadable = computed(() => secure.unreadable.has(props.note.id))
const rowLocked = computed(() => isEncryptedEnvelope(props.note.title))

const canMove = computed(
  () =>
    !props.hideDelete &&
    !folders.isSecureFolder(props.note.folder_id),
)

const draft = ref('')
const inputRef = ref<InstanceType<typeof RetroInput> | null>(null)

/** P3: mảng dùng chung từ chỉ mục — không quét cả kho, không đổi tham chiếu khi body ghi chú khác thay đổi. */
const bodies = computed(() => notes.bodiesByNote.get(props.note.id) ?? NO_BODIES)

const label = computed(() => {
  if (rowLocked.value) return t(unreadable.value ? 'notes.unreadable' : 'account.lockedNote')
  const name = noteListLabel(props.note, bodies.value, t('notes.untitled'))
  return unreadable.value ? `${name} · ${t('notes.unreadable')}` : name
})

const titleHtml = computed(() =>
  highlightQueryHtml(label.value, props.highlightQuery ?? ''),
)

const folderNameForNote = computed((): string | null => {
  const id = props.note.folder_id
  if (!id) return null
  return folders.folders.find((f) => f.id === id)?.name ?? null
})


const searchSnippetHtml = computed((): string => {
  if (!props.showFolderPath || !props.highlightQuery?.trim()) return ''
  const plain = searchBodySnippetPlain(bodies.value, props.highlightQuery)
  if (!plain) return ''
  return highlightQueryHtml(plain, props.highlightQuery)
})

watch(
  () => props.renaming,
  async (v) => {
    if (v) {
      const t = props.note.title.trim()
      const firstPlain = plainTextFromHtml(
        bodies.value[0]?.content ?? '',
      )
      draft.value = t || firstLinePreview(firstPlain, 80)
      await nextTick()
      inputRef.value?.focus()
    }
  },
)

function onMainClick(): void {
  if (props.renaming || unreadable.value) return
  if (rowLocked.value) {
    useAccountCryptoStore().unlockModalOpen = true
    return
  }
  notes.selectNote(props.note.id)
}

function onDblClick(e: MouseEvent): void {
  e.preventDefault()
  e.stopPropagation()
  emit('request-rename', props.note.id)
}

async function commitRename(): Promise<void> {
  const raw = draft.value.trim()
  const prev = props.note.title.trim()
  // U40: tên là bắt buộc — xóa trắng thì giữ tên cũ.
  if (raw !== '' && raw !== prev) {
    try {
      await notes.updateNote(props.note.id, { title: raw })
    } catch (e) {
      console.error(e)
    }
  }
  emit('rename-done')
}

function onCancel(): void {
  emit('rename-done')
}

function onRenameKeydown(e: KeyboardEvent): void {
  if (e.key === 'Enter') {
    e.preventDefault()
    void commitRename()
  }
  if (e.key === 'Escape') {
    e.preventDefault()
    onCancel()
  }
}
</script>

<template>
  <div
    class="note-item ds-row"
    :class="{
      'note-item--active ds-row--selected': selected,
      'note-item--search-hit': showFolderPath && hideDelete,
    }"
    :title="t('note.renameHint')"
  >
    <RetroInput
      v-if="renaming"
      :id="`note-rename-${note.id}`"
      ref="inputRef"
      v-model="draft"
      placeholder="label_"
      autocomplete="off"
      @blur="commitRename"
      @keydown="onRenameKeydown"
    />
    <template v-else>
      <div class="note-item__top">
        <button
          type="button"
          class="note-item__main"
          :title="showFolderPath && folderNameForNote ? `${folderNameForNote} · ${label}` : label"
          @click="onMainClick"
          @dblclick="onDblClick"
        >
          <div
            class="note-item__main-body"
            :class="{ 'note-item__main-body--search-path': showFolderPath }"
          >
            <template v-if="highlightQuery?.trim()">
              <template v-if="showFolderPath">
                <span class="note-item__search-title" v-html="titleHtml" />
                <!-- U42: chỉ tên thư mục — tên ghi chú đã ở dòng trên. -->
                <span v-if="folderNameForNote" class="note-item__search-path">{{ folderNameForNote }}</span>
                <span
                  v-if="searchSnippetHtml"
                  class="note-item__search-snippet"
                  v-html="searchSnippetHtml"
                />
              </template>
              <span v-else class="note-item__title" v-html="titleHtml" />
            </template>
            <template v-else>
              {{ label }}
            </template>
          </div>
          <div class="note-item__foot">
            {{ formatListUpdatedAt(note.updated_at) }}
          </div>
        </button>
        <ListItemSettingsMenu
          v-if="!hideDelete"
          :settings-title="t('note.actionsTitle')"
          :rename-title="t('note.renameTitle')"
          :move-title="canMove ? t('note.moveTitle') : undefined"
          :delete-title="t('note.deleteTitle')"
          @rename="emit('request-rename', note.id)"
          @move="emit('move', note.id)"
          @delete="emit('delete', note.id)"
        />
      </div>
    </template>
  </div>
</template>

<style scoped>
.note-item {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 2px;
  margin-bottom: 2px;
}

.note-item__top {
  display: flex;
  align-items: center;
  gap: 2px;
  padding-right: 2px;
}

/* U11 (ADN popover): dòng phẳng — nền / vạch chọn ở ds-row (ds.css). ⚙ chỉ hiện khi rê chuột, đang
   chọn hoặc focus bàn phím. */
.note-item :deep(.list-settings) {
  opacity: 0;
  transition: opacity 0.12s linear;
}

.note-item:hover :deep(.list-settings),
.note-item:focus-within :deep(.list-settings),
.note-item--active :deep(.list-settings),
.note-item :deep(.list-settings:has([aria-expanded='true'])) {
  opacity: 1;
}

.note-item__main {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  margin: 0;
  padding: 7px 10px 7px 12px;
  border: none;
  border-radius: var(--radius-md);
  background: transparent;
  color: var(--text-secondary);
  font-family: inherit;
  font-size: var(--font-size-sm);
  text-align: left;
  cursor: pointer;
}

.note-item__main-body {
  width: 100%;
  min-width: 0;
  text-align: left;
}

.note-item__main-body--search-path {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 4px;
  white-space: normal;
  word-break: break-word;
}

/* Kết quả tìm: dòng phẳng, ngăn nhau bằng đường kẻ mảnh (không còn thẻ có viền). */
.note-item--search-hit {
  margin-bottom: 0;
  border-bottom: 1px solid var(--border);
  border-radius: 0;
}

.note-item--search-hit:last-child {
  border-bottom: none;
}

.note-item__search-title {
  font-size: var(--font-size-sm);
  font-weight: 600;
  color: var(--text-secondary);
  line-height: 1.35;
  width: 100%;
  text-align: left;
}

.note-item__search-path {
  font-size: 10px;
  color: var(--text-muted);
  line-height: 1.35;
  width: 100%;
  text-align: left;
  word-break: break-word;
}

.note-item__search-snippet {
  font-size: 10px;
  color: var(--text-muted);
  line-height: 1.4;
  width: 100%;
  text-align: left;
  word-break: break-word;
  margin-top: 2px;
}

.note-item__search-title :deep(.search-hit),
.note-item__search-path :deep(.search-hit),
.note-item__search-snippet :deep(.search-hit) {
  background: var(--search-hit-bg);
  color: var(--text-primary);
}

.note-item:hover .note-item__main {
  color: var(--text-primary);
}

.note-item--active .note-item__main {
  color: var(--text-primary);
  font-weight: 600;
}

.note-item--active .note-item__main-body--search-path {
  color: var(--text-secondary);
}

.note-item--active .note-item__search-title {
  color: var(--text-primary);
}

.note-item--active .note-item__search-path {
  color: var(--text-muted);
}

.note-item__main:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}

.note-item__title :deep(.search-hit) {
  background: var(--search-hit-bg);
  color: var(--text-primary);
}

.note-item__foot {
  align-self: flex-start;
  width: 100%;
  font-size: 10px;
  line-height: 1.2;
  color: var(--text-muted);
  text-align: left;
}
</style>
