<script setup lang="ts">
import { computed } from 'vue'
import { useBookmarksStore } from '@/stores/bookmarks'
import { useLangStore } from '@/stores/uiLang'
import { bookmarkOpenMode } from '@/utils/safeUrl'

/** B10: tên một bookmark, bấm là mở. chrome:// và file:// phải qua chrome.tabs; javascript: / data: không mở. */
const props = defineProps<{ url: string }>()
const bm = useBookmarksStore()
const { t } = useLangStore()
const mode = computed(() => bookmarkOpenMode(props.url))

async function openTab(active: boolean): Promise<void> {
  try {
    // Chrome chỉ cho extension mở file:// khi người dùng bật "Cho phép truy cập URL của tệp".
    if (props.url.startsWith('file:') && !(await chrome.extension.isAllowedFileSchemeAccess())) throw new Error('file')
    await chrome.tabs.create({ url: props.url, active })
  } catch {
    bm.notice = t('bookmark.openRefused')
  }
}

function onClick(e: MouseEvent): void {
  if (mode.value !== 'tab' || e.button > 1) return
  e.preventDefault()
  void openTab(e.button === 0 && !e.ctrlKey && !e.metaKey)
}
</script>

<template>
  <button v-if="mode === 'blocked'" type="button" class="bm-link bm-link--blocked" :title="url" @click="bm.notice = t('bookmark.openBlocked')">
    <slot />
  </button>
  <a v-else class="bm-link" :href="url" target="_blank" rel="noopener noreferrer" :title="url" @click="onClick" @auxclick="onClick">
    <slot />
  </a>
</template>

<style scoped>
.bm-link {
  color: var(--text-secondary);
  text-decoration: none;
}
.bm-link:hover {
  color: var(--accent);
  text-decoration: underline;
}
.bm-link:focus-visible {
  outline-offset: -2px;
  border-radius: var(--radius-sm);
}
.bm-link--blocked {
  padding: 0;
  border: 0;
  background: none;
  font: inherit;
  letter-spacing: inherit;
  text-align: left;
  color: var(--text-muted);
  cursor: pointer;
}
.bm-link--blocked:hover {
  color: var(--text-muted);
}
</style>
