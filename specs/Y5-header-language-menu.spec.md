# Y5 — Nút ngôn ngữ trên thanh trên: ☀ Dark/Light › VI / EN › ⚙ Setting › tài khoản

> **Failing test:** `specs/Y5-header-language-menu.test.mjs`. Thuộc `specs/ROADMAP-Y.md` (2.5.0), làm sau Y4 và A6.
> **Sir (2026-12-24):** "Mình muốn dời Language này ra ngoài đặt ở vị trí như này Dark/Light Mode - VI / EN - Setting. Khi user click
> vào sẽ select ra cờ Vietnam vs text là VI" → chốt phương án của Writer: nút hiện cờ + mã ngôn ngữ **đang dùng**, bấm mở menu hai
> dòng; bỏ mục Language trong Cài đặt; kèm sửa `<html lang>`.

## Vì sao

Y4 để BBQOne tự chọn ngôn ngữ theo trình duyệt → người dùng cần một chỗ sửa lại ngay trước mắt, không phải mở Cài đặt mới thấy.
Không làm kiểu "bấm là đổi ngay": nút ghi "VI" dễ bị hiểu hai nghĩa (đang là VI, hay bấm để sang VI).

## Sửa

### A. Mới: `src/components/layout/LangMenu.vue` — theo mẫu `AccountMenu.vue` (đóng khi bấm ra ngoài / Tab ra / Esc)

```vue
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
```

Dùng lại ba khóa i18n sẵn có: `settings.language`, `settings.langEN`, `settings.langVI`. Không thêm khóa mới.

### B. `src/pages/App.vue` — header phải

```html
          <ThemeModeToggle />
          <!-- Y5: ngôn ngữ đứng giữa ☀ và ⚙ (Sir: Dark/Light › VI/EN › Setting). -->
          <LangMenu />
          <!-- U24: ⚙ ngay trước tài khoản, như Gmail. -->
          <IconButton :label="t('app.aria.settings')" @click="showSettings = true">
```

Import `LangMenu` từ `@/components/layout/LangMenu.vue`. Đúng **một** `<LangMenu` trong template.

### C. `src/components/layout/SettingsModal.vue` — bỏ mục Language

Xóa cả khối `<SettingsAccordionSection :title="t('settings.language')" …>` (kèm chú thích `<!-- Language selection -->`), hằng
`LANG_OPTIONS`, import `LangFlagIcon` và mọi CSS `.settings-lang-*`. Mục đầu tiên của Cài đặt nay là `<OmniboxSettingsSection />`
(vẫn gập sẵn như hiện tại — `default-open="false"`). Nếu `langStore` không còn dùng trong file thì bỏ luôn (giữ `t`).

### D. `src/stores/uiLang.ts` — `<html lang>` theo ngôn ngữ đang dùng

`index.html` ghi cứng `<html lang="en">`: giao diện tiếng Việt vẫn khai là tiếng Anh → trình đọc màn hình đọc sai giọng, Chrome có thể
mời dịch trang. Thêm (import thêm `watch` từ `vue`), ngay sau khai báo `lang`:

```ts
  /** Y5: `<html lang>` theo ngôn ngữ đang dùng (trình đọc màn hình, lời mời dịch trang của Chrome). Nơi không có DOM thì bỏ qua. */
  function applyHtmlLang(l: LangCode): void {
    if (typeof document !== 'undefined' && document.documentElement) document.documentElement.lang = l
  }
  watch(lang, applyHtmlLang, { immediate: true, flush: 'sync' })
```

### E. i18n + tài liệu

- `src/i18n/en.ts`, `src/i18n/vi.ts`: xóa khóa `settings.languageDesc` (hết chỗ dùng). Ba khóa ở mục A giữ nguyên.
- `README.md` › "What changed in 2.5.0": thêm gạch **Language button** (cờ + VI / EN trên thanh trên, giữa nút sáng / tối và Cài đặt; mục
  Language trong Settings đã bỏ; dẫn spec này). Sửa gạch **Default language** của Y4: chỗ nói đổi ngôn ngữ "in Settings" thành nút
  ngôn ngữ trên thanh trên. Nếu bảng Features / mục khác của README còn nói đổi ngôn ngữ trong Settings thì sửa theo.
- `docs/DEPLOY-2.5.0.md`: bảng mục 1 thêm dòng "Nút ngôn ngữ"; bước kiểm tay "Ngôn ngữ mặc định" đổi "trong Cài đặt" thành
  "bằng nút ngôn ngữ trên thanh trên (cờ + VI / EN)".
- `DESIGN.md`: bảng nút của header thêm dòng `LangMenu` (đứng giữa Theme và Settings); dòng "Settings sections (current)" bỏ
  "Language".

## Test cũ đổi có chủ đích (Writer đã sửa sẵn trong commit `docs(Y5)`)

| Test | Trước | Nay |
|---|---|---|
| `U9.2` – `U9.4` (`specs/U9-language-flags.test.mjs`) | đọc khối Language trong `SettingsModal.vue` (radiogroup, cờ không chữ) | đọc `LangMenu.vue`: không `RetroButton`, không `:disabled`; `role="menu"` + `menuitemradio` + `:aria-checked`; tên ngôn ngữ hiện bằng chữ trong menu (Sir muốn cờ + chữ) |
| `specs/e2e/y4.mjs` (kịch bản audit) | chọn English trong Cài đặt | chọn bằng nút ngôn ngữ trên thanh trên |

## KHÔNG được đổi

Khóa kho `ui_lang`; `setLang` / `loadLang` / mặc định theo trình duyệt (Y4); thứ tự ☀ › ⚙ › tài khoản đang được U24 / U27 / U34 kiểm
(chỉ chèn `LangMenu` vào giữa ☀ và ⚙); `LangFlagIcon.vue` (U9.1); manifest, quyền, `package.json`; mô tả Store (R11 đang kiểm đúng 6
dòng); các file `specs/`.

## Test

| Ca | Kiểm |
|---|---|
| Y5.1 | `LangMenu.vue`: nút `aria-haspopup="menu"` + `:aria-expanded` + `aria-label` có tên ngôn ngữ đang dùng, hiện `LangFlagIcon :locale="lang"` + mã viết hoa; menu `role="menu"` có đúng hai mục `menuitemradio` (vi, en) với `:aria-checked`, cờ + tên (`t(opt.labelKey)`) + dấu tích; chọn gọi `langStore.setLang`; Esc đóng và trả focus; ↑ / ↓ đổi mục; bấm ra ngoài đóng; `onBeforeUnmount` gỡ listener |
| Y5.2 | `App.vue`: thứ tự trong header phải là `<ThemeModeToggle` < `<LangMenu` < ⚙ (`name="settings"`) < `<AccountMenu`; đúng một `<LangMenu`; có import |
| Y5.3 | `SettingsModal.vue`: không còn `settings-lang`, `LANG_OPTIONS`, `LangFlagIcon`, `setLang(`, `t('settings.language')` |
| Y5.4 | Store `uiLang` **thật** với `document` giả: tạo store → `document.documentElement.lang` = ngôn ngữ mặc định; `setLang('vi')` → `vi` ngay; `loadLang` với kho `en` → `en`; không có `document` thì không ném lỗi |
| Y5.5 | i18n: `settings.languageDesc` đã xóa ở cả hai; `settings.language` / `settings.langEN` / `settings.langVI` còn |
| Y5.6 | Tài liệu: README 2.5.0 có gạch **Language button** dẫn spec này; DEPLOY-2.5.0 nhắc "nút ngôn ngữ"; DESIGN có `LangMenu` và dòng Settings sections không còn "Language" |

## Nghiệm thu

Test GREEN · mọi harness PASS (U9, U22, U24, U26, U27, U34, Y4 vẫn xanh) · `vue-tsc` sạch · build OK · `npm audit` 0. Writer kiểm
trên Chromium (en sáng + vi tối, 800 × 600): nút đứng đúng chỗ, không tràn thanh trên, chip lịch còn chỗ; bấm mở menu, chọn
Tiếng Việt → cả giao diện đổi ngay, nút thành cờ Việt + VI, `<html lang="vi">`, kho `ui_lang = vi`; Esc / bấm ra ngoài đóng;
bàn phím ↑ ↓ Enter; mở Cài đặt không còn mục Language; menu không bị màn chào / hộp thoại che sai lớp.

## Y5b — chỉnh sau khi Sir xem ảnh (2026-12-24)

> **Sir:** "Vị trí đã đúng, nhưng trên thanh chính không hiện Flag chỉ hiện text VI hoặc EN, chỉ khi bấm vào mới hiện Flag + text. Select đã làm đúng."

1. `LangMenu.vue`: nút trên thanh trên **chỉ hiện chữ** `VI` / `EN` — bỏ dòng `<span class="lang-menu__flag"><LangFlagIcon :locale="lang" /></span>` trong nút (khối mã ở mục A đã cập nhật). Menu giữ nguyên cờ + tên + dấu tích. `aria-label` của nút giữ nguyên.
2. `docs/CHROME-STORE-LISTING.md` mục Language: dòng "UI: English + Vietnamese (chosen in Settings, independent of Chrome's language)" đã sai từ Y4 / Y5 → "UI: English + Vietnamese (follows the browser language by default; switch with the language button in the header)".
3. `README.md` / `docs/DEPLOY-2.5.0.md` / `DESIGN.md`: chỗ nào tả nút là "cờ + VI / EN" sửa thành "chữ VI / EN, bấm mở menu có cờ".

| Ca | Kiểm |
|---|---|
| Y5.1 (đổi) | nút **không** chứa `LangFlagIcon`, vẫn hiện `lang.toUpperCase()`; các mục menu vẫn có cờ |
| Y5.7 | `CHROME-STORE-LISTING.md` không còn "chosen in Settings"; có "language button" |
