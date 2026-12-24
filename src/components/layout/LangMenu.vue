<script setup lang="ts">
  /**
   * Y5: nút ngôn ngữ trên thanh trên (☀ › VI/EN › ⚙ › tài khoản). Nút hiện cờ + mã ngôn ngữ ĐANG dùng; bấm mở menu hai
   * dòng (dấu tích ở dòng đang chọn) — không đổi ngay khi bấm nút, để "VI" không bị hiểu thành "bấm để sang VI".
   */
  import { nextTick, onBeforeUnmount, ref, watch } from 'vue'
  import { storeToRefs } from 'pinia'
  import AppIcon from '@/components/ui/AppIcon.vue'
  import LangFlagIcon from '@/components/ui/LangFlagIcon.vue'
  import { useLangStore, type LangCode } from '@/stores/uiLang'

  const LANG_OPTIONS: readonly { code: LangCode; labelKey: 'settings.langEN' | 'settings.langVI' }[] = [
    { code: 'vi', labelKey: 'settings.langVI' },
    { code: 'en', labelKey: 'settings.langEN' },
  ]

  const langStore = useLangStore()
  const { t } = langStore
  const { lang } = storeToRefs(langStore)

  const open = ref(false)
  const rootRef = ref<HTMLElement | null>(null)
  const triggerRef = ref<HTMLButtonElement | null>(null)
  const itemRefs = ref<HTMLButtonElement[]>([])

  async function openMenu(): Promise<void> {
    open.value = true
    await nextTick()
    const current = LANG_OPTIONS.findIndex((o) => o.code === lang.value)
    itemRefs.value[Math.max(current, 0)]?.focus()
  }

  function closeMenu(returnFocus: boolean): void {
    if (!open.value) return
    open.value = false
    if (returnFocus) void nextTick(() => triggerRef.value?.focus())
  }

  function toggle(): void {
    if (open.value) closeMenu(false)
    else void openMenu()
  }

  async function choose(code: LangCode): Promise<void> {
    closeMenu(true)
    if (code !== lang.value) await langStore.setLang(code)
  }

  function onKeydown(e: KeyboardEvent): void {
    if (!open.value) return
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      closeMenu(true)
      return
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    const items = itemRefs.value
    const at = items.findIndex((el) => el === document.activeElement)
    const next = e.key === 'ArrowDown' ? (at + 1) % items.length : (at - 1 + items.length) % items.length
    items[next]?.focus()
  }

  /** Bấm ra ngoài → đóng (không kéo focus về nút — người dùng đang bấm chỗ khác). */
  function onDocPointerDown(e: PointerEvent): void {
    if (rootRef.value && !rootRef.value.contains(e.target as Node)) closeMenu(false)
  }

  /** Tab ra khỏi menu → đóng. */
  function onFocusOut(e: FocusEvent): void {
    const next = e.relatedTarget as Node | null
    if (next && rootRef.value && !rootRef.value.contains(next)) closeMenu(false)
  }

  watch(open, (isOpen) => {
    if (isOpen) document.addEventListener('pointerdown', onDocPointerDown, true)
    else document.removeEventListener('pointerdown', onDocPointerDown, true)
  })

  onBeforeUnmount(() => {
    document.removeEventListener('pointerdown', onDocPointerDown, true)
  })
</script>

<template>
  <div ref="rootRef" class="lang-menu" @keydown="onKeydown" @focusout="onFocusOut">
    <button
      ref="triggerRef"
      type="button"
      class="lang-menu__trigger"
      :aria-label="`${t('settings.language')}: ${t(lang === 'vi' ? 'settings.langVI' : 'settings.langEN')}`"
      :title="t('settings.language')"
      aria-haspopup="menu"
      :aria-expanded="open"
      @click="toggle"
    >
      <span class="lang-menu__flag"><LangFlagIcon :locale="lang" /></span>
      <span class="lang-menu__code" aria-hidden="true">{{ lang.toUpperCase() }}</span>
    </button>
    <div v-if="open" class="lang-menu__menu" role="menu" :aria-label="t('settings.language')">
      <button
        v-for="opt in LANG_OPTIONS"
        :key="opt.code"
        ref="itemRefs"
        type="button"
        class="lang-menu__item"
        role="menuitemradio"
        :aria-checked="lang === opt.code"
        :lang="opt.code"
        @click="choose(opt.code)"
      >
        <span class="lang-menu__flag"><LangFlagIcon :locale="opt.code" /></span>
        <span class="lang-menu__name">{{ t(opt.labelKey) }}</span>
        <AppIcon v-if="lang === opt.code" name="check" :size="15" class="lang-menu__check" />
      </button>
    </div>
  </div>
</template>

<style scoped>
  .lang-menu {
    position: relative;
    display: inline-flex;
    flex: 0 0 auto;
  }

  .lang-menu__trigger {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 32px;
    padding: 0 8px;
    border: 1px solid transparent;
    border-radius: var(--radius-pill);
    background: transparent;
    color: var(--text-secondary);
    font: inherit;
    font-size: 12px;
    font-weight: 600;
    line-height: 1;
    cursor: pointer;
    transition: background 0.12s linear;
  }

  .lang-menu__trigger:hover,
  .lang-menu__trigger[aria-expanded='true'] {
    background: var(--surface-accent-muted);
    color: var(--text-primary);
  }

  .lang-menu__trigger:focus-visible,
  .lang-menu__item:focus-visible {
    outline: 2px solid var(--focus-ring);
    outline-offset: 2px;
  }

  /* Cờ nhỏ hơn bản trong Cài đặt cũ (40 px) để vừa nút 32 px. */
  .lang-menu__flag :deep(.lang-flag-svg) {
    width: 20px;
    height: calc(20px * 30 / 57);
  }

  .lang-menu__menu {
    position: absolute;
    top: calc(100% + 6px);
    right: 0;
    z-index: 10002;
    min-width: 190px;
    padding: 6px;
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    background: var(--bg-panel);
    box-shadow: 0 12px 32px var(--panel-ring);
  }

  .lang-menu__item {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    min-height: 34px;
    padding: 0 10px;
    border: none;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--text-primary);
    font: inherit;
    font-size: var(--font-size-sm);
    text-align: left;
    white-space: nowrap;
    cursor: pointer;
  }

  .lang-menu__item:hover {
    background: var(--surface-accent-muted);
  }

  .lang-menu__name {
    flex: 1 1 auto;
  }

  .lang-menu__check {
    flex: 0 0 auto;
    color: var(--accent);
  }
</style>
