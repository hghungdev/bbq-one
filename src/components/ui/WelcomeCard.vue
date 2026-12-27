<script setup lang="ts">
/**
 * X2: màn chào một lần cho người vừa cài. Chỉ vẽ + phát `close` — App.vue quyết khi nào hiện và ghi cờ "đã xem".
 * Bấm nền không đóng (U31); Esc, ✕ và "Bắt đầu" đóng.
 */
import { computed, onMounted, ref } from 'vue'
import AppIcon from '@/components/ui/AppIcon.vue'
import IconButton from '@/components/ui/IconButton.vue'
import RetroButton from '@/components/ui/RetroButton.vue'
import { DEFAULT_GLOBAL_SHORTCUT, GLOBAL_COMMAND } from '@/constants/shortcuts'
import { useLangStore } from '@/stores/uiLang'

const emit = defineEmits<{ close: [] }>()

const { t } = useLangStore()

/** A3: phím Chrome đang gán thật; rỗng = chưa gán. Chưa đọc xong / không đọc được → phím gợi ý trong manifest. */
const globalShortcut = ref(DEFAULT_GLOBAL_SHORTCUT)

const tips = computed(() => [
  { icon: 'device', textKey: 'welcome.tip.local' },
  { icon: 'list', textKey: 'welcome.tip.sections' },
  { icon: 'search', textKey: 'welcome.tip.omnibox' },
  { icon: 'keyboard', textKey: globalShortcut.value ? 'welcome.tip.shortcut' : 'welcome.tip.shortcutUnset' },
  { icon: 'upload-cloud', textKey: 'welcome.tip.backup' },
] as const)

const panelRef = ref<HTMLElement | null>(null)

async function loadGlobalShortcut(): Promise<void> {
  try {
    const command = (await chrome.commands?.getAll())?.find((c) => c.name === GLOBAL_COMMAND)
    if (command) globalShortcut.value = command.shortcut ?? ''
  } catch {
    // Không đọc được → giữ phím gợi ý.
  }
}

onMounted(() => {
  panelRef.value?.querySelector<HTMLButtonElement>('.welcome__actions button')?.focus()
  void loadGlobalShortcut()
})

function onKeydown(e: KeyboardEvent): void {
  if (e.key !== 'Escape') return
  e.preventDefault()
  emit('close')
}
</script>

<template>
  <Teleport to="body">
    <div class="welcome__backdrop bbqone-overlay" role="presentation" @mousedown.self.prevent>
      <div
        ref="panelRef"
        class="welcome"
        role="dialog"
        aria-modal="true"
        aria-labelledby="welcome-title"
        tabindex="-1"
        @keydown="onKeydown"
      >
        <header class="welcome__header">
          <h2 id="welcome-title" class="welcome__title">{{ t('welcome.title') }}</h2>
          <IconButton variant="default" :label="t('common.close')" @click="emit('close')">
            <AppIcon name="close" :size="18" />
          </IconButton>
        </header>
        <ul class="welcome__tips">
          <li v-for="tip in tips" :key="tip.textKey" class="welcome__tip">
            <AppIcon :name="tip.icon" :size="18" class="welcome__tip-icon" />
            <span>{{ t(tip.textKey, { shortcut: globalShortcut }) }}</span>
          </li>
        </ul>
        <div class="welcome__actions">
          <RetroButton primary @click="emit('close')">{{ t('welcome.start') }}</RetroButton>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
/* Hộp chào: một tấm, không hộp lồng hộp. */
.welcome__backdrop {
  position: fixed;
  inset: 0;
  z-index: 8600;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  background: var(--overlay-scrim);
}

.welcome {
  width: 100%;
  max-width: 460px;
  max-height: 100%;
  overflow: hidden auto;
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  background:
    radial-gradient(
      ellipse 110% 80% at 50% 0%,
      color-mix(in srgb, var(--accent) 5%, transparent) 0%,
      transparent 58%
    ),
    var(--bg-secondary);
  box-shadow: 0 12px 48px var(--panel-ring);
  outline: none;
}

.welcome__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 16px 14px 8px 20px;
}

.welcome__title {
  margin: 0;
  color: var(--text-primary);
  font-size: var(--font-size-lg);
  font-weight: 700;
  line-height: 1.35;
}

.welcome__tips {
  display: flex;
  flex-direction: column;
  gap: 14px;
  margin: 0;
  padding: 8px 20px 18px;
  list-style: none;
}

.welcome__tip {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  color: var(--text-primary);
  font-size: var(--font-size-base);
  line-height: 1.45;
}

.welcome__tip-icon {
  flex: 0 0 auto;
  margin-top: 1px;
  color: var(--accent);
}

.welcome__actions {
  display: flex;
  justify-content: flex-end;
  margin: 0 20px;
  padding: 12px 0 16px;
  border-top: 1px solid var(--border);
}
</style>
