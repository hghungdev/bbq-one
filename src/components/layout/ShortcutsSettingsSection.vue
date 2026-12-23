<script setup lang="ts">
import { onMounted, ref } from 'vue'
import SettingsAccordionSection from '@/components/layout/SettingsAccordionSection.vue'
import { APP_SHORTCUTS, GLOBAL_COMMAND, splitShortcut } from '@/constants/shortcuts'
import type { I18nKey } from '@/i18n/en'
import { useLangStore } from '@/stores/uiLang'

/** X1: Cài đặt › Phím tắt — phím mở BBQOne đang gán trong Chrome + các phím trong app (chỉ liệt kê). */
const { t } = useLangStore()

/** Rỗng = chưa gán (extension khác đã giữ phím gợi ý, hoặc người dùng tự gỡ). */
const globalKeys = ref<string[]>([])

onMounted(async () => {
  try {
    const commands = (await chrome.commands?.getAll()) ?? []
    globalKeys.value = splitShortcut(commands.find((c) => c.name === GLOBAL_COMMAND)?.shortcut)
  } catch {
    // Không đọc được → hiện "Chưa gán"; nút Đổi phím tắt vẫn dùng được.
  }
})

/** Chrome không cho extension tự đổi phím — chỉ mở được trang của Chrome. */
function openChromeShortcuts(): void {
  void chrome.tabs.create({ url: 'chrome://extensions/shortcuts' })
}
</script>

<template>
  <SettingsAccordionSection :title="t('settings.shortcuts.title')" :default-open="false">
    <div class="shortcuts__global">
      <span class="shortcuts__label">{{ t('settings.shortcuts.global') }}</span>
      <span v-if="globalKeys.length > 0" class="shortcuts__keys">
        <kbd v-for="(key, i) in globalKeys" :key="i" class="shortcuts__key">{{ key }}</kbd>
      </span>
      <span v-else class="shortcuts__unassigned">{{ t('settings.shortcuts.unassigned') }}</span>
      <button type="button" class="ds-text-action shortcuts__change" @click="openChromeShortcuts">
        {{ t('settings.shortcuts.change') }}
      </button>
    </div>
    <p class="shortcuts__heading">{{ t('settings.shortcuts.inApp') }}</p>
    <dl class="shortcuts__list">
      <div v-for="s in APP_SHORTCUTS" :key="s.labelKey" class="shortcuts__row">
        <dt class="shortcuts__keys">
          <kbd v-for="key in s.keys" :key="key" class="shortcuts__key">{{ key }}</kbd>
        </dt>
        <dd class="shortcuts__label">{{ t(s.labelKey as I18nKey) }}</dd>
      </div>
    </dl>
  </SettingsAccordionSection>
</template>

<style scoped>
.shortcuts__global {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 10px;
}

.shortcuts__label {
  min-width: 0;
  margin: 0;
  color: var(--text-primary);
  font-size: var(--font-size-sm);
  line-height: 1.4;
}

.shortcuts__unassigned {
  color: var(--text-muted);
  font-size: var(--font-size-sm);
}

.shortcuts__change {
  margin-left: auto;
  font-size: var(--font-size-sm);
}

.shortcuts__heading {
  margin: 10px 0 6px;
  color: var(--text-muted);
  font-size: var(--font-size-sm);
}

.shortcuts__list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin: 0;
}

.shortcuts__row {
  display: grid;
  grid-template-columns: 92px minmax(0, 1fr);
  align-items: center;
  gap: 10px;
}

.shortcuts__keys {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 4px;
}

.shortcuts__key {
  min-width: 20px;
  padding: 2px 6px;
  border: 1px solid var(--border);
  border-bottom-width: 2px;
  border-radius: 6px;
  background: var(--bg-secondary);
  color: var(--text-secondary);
  font-family: inherit;
  font-size: 10px;
  font-weight: 600;
  line-height: 1.4;
  text-align: center;
  white-space: nowrap;
}
</style>
