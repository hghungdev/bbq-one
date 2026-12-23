# X1 — Phím tắt mở BBQOne từ bất kỳ đâu + mục "Phím tắt" trong Cài đặt

> **Failing test:** `specs/X1-shortcuts.test.mjs`. **Sir (2026-12-23):** chọn "Phím tắt mở nhanh" cho 2.4.0.
> Làm **sau A1** (bảng phím tắt có Ctrl+Enter của công cụ mã hóa).

## Hiện trạng

- Muốn mở BBQOne phải bấm icon trên thanh công cụ (hoặc gõ `bbq` trên thanh địa chỉ). `public/manifest.json` không có
  khóa `commands`.
- Trong app đã có phím tắt (`pages/App.vue` › `onGlobalKeydown`: F2, Ctrl+F, Ctrl+N, Ctrl+S; Esc; ↑ ↓ trên thanh dọc)
  nhưng **không chỗ nào liệt kê** — người dùng chỉ thấy Ctrl+F trong tooltip ô tìm.

## Sửa

### 1. `public/manifest.json` — thêm khóa `commands` (không phải quyền, không cảnh báo khi cập nhật)

```json
  "commands": {
    "_execute_action": {
      "suggested_key": { "default": "Alt+Shift+O", "mac": "Alt+Shift+O" }
    }
  },
```

`_execute_action` do Chrome tự xử lý (mở popup) — **không** thêm code ở `background.ts`, **không** thêm `description`
(tài liệu Chrome: mô tả bị bỏ qua với lệnh Action). `Alt+Shift+O` không trùng phím có sẵn nào của Chrome (đã tra trang
phím tắt của Chrome 2026-12-23: họ Alt+Shift chỉ có I, A, N, T). Máy đã có extension khác giữ
`Alt+Shift+O` thì Chrome để trống, người dùng tự gán ở `chrome://extensions/shortcuts`. Mảng `permissions`,
`optional_permissions`, `host_permissions`, CSP **giữ nguyên từng ký tự**.

### 2. `src/constants/shortcuts.ts` (mới, thuần — không import)

```ts
export interface AppShortcut { keys: readonly string[]; labelKey: string }   // mỗi phần tử keys = một <kbd>
export const GLOBAL_COMMAND = '_execute_action'
export const DEFAULT_GLOBAL_SHORTCUT = 'Alt+Shift+O'
export const APP_SHORTCUTS: readonly AppShortcut[] = [
  { keys: ['Ctrl', 'F'], labelKey: 'shortcuts.search' },
  { keys: ['Ctrl', 'N'], labelKey: 'shortcuts.newNote' },
  { keys: ['Ctrl', 'S'], labelKey: 'shortcuts.save' },
  { keys: ['F2'], labelKey: 'shortcuts.rename' },
  { keys: ['Ctrl', 'Enter'], labelKey: 'shortcuts.runCrypto' },
  { keys: ['Esc'], labelKey: 'shortcuts.close' },
  { keys: ['↑', '↓'], labelKey: 'shortcuts.rail' },
  { keys: ['bbq', 'Space'], labelKey: 'shortcuts.omnibox' },
  { keys: ['Alt', 'Enter'], labelKey: 'shortcuts.omniboxCopy' },
]
export function splitShortcut(shortcut: string | null | undefined): string[]
```

`splitShortcut` tách chuỗi `chrome.commands.getAll()` trả về thành từng phím để vẽ `<kbd>`:
`'Alt+Shift+O'` → `['Alt', 'Shift', 'O']`; rỗng / `null` / `undefined` → `[]`; macOS trả ký hiệu dính liền
(`'⇧⌘Y'`, `'⌥⇧O'`) → tách từng ký hiệu bổ trợ `⌃ ⌥ ⇧ ⌘` rồi phần còn lại (`['⇧', '⌘', 'Y']`); bỏ khoảng trắng thừa.

Bảng này là **nguồn duy nhất** cho giao diện; test X1.3 chốt mỗi dòng Ctrl+chữ / F2 còn được `onGlobalKeydown` xử lý
thật (ai gỡ phím tắt mà quên bảng → test đỏ).

### 3. `src/components/layout/ShortcutsSettingsSection.vue` (mới)

Cùng khuôn `OmniboxSettingsSection.vue` (bọc `SettingsAccordionSection`, `:default-open="false"`, token `ds.css`):

```
▸ PHÍM TẮT
  Mở BBQOne từ bất kỳ đâu        [Alt] [Shift] [O]        Đổi phím tắt…
  (chưa gán → chữ "Chưa gán" thay các phím)
  Trong BBQOne
    [Ctrl] [F]      Tìm trong mục đang mở
    [Ctrl] [N]      Ghi chú mới trong thư mục đang chọn
    …  (v-for APP_SHORTCUTS)
```

- `onMounted`: `chrome.commands?.getAll()` → tìm `name === GLOBAL_COMMAND` → `splitShortcut(cmd.shortcut)`. Lỗi / không
  có API → coi như chưa gán (không ném lỗi ra console).
- "Đổi phím tắt…" (nút chữ `ds-text-action`): `chrome.tabs.create({ url: 'chrome://extensions/shortcuts' })`.
- Mỗi phím một thẻ `<kbd>`; danh sách trong app là `<dl>` hoặc bảng có nhãn đọc được, `v-for="s in APP_SHORTCUTS"`.

### 4. `src/components/layout/SettingsModal.vue`

Thêm `<ShortcutsSettingsSection />` ngay **sau** `<OmniboxSettingsSection />` (hiện ở dòng 228) + import. Không đổi gì
khác.

### 5. i18n (`en.ts` + `vi.ts`)

`settings.shortcuts.title` ("Keyboard shortcuts" / "Phím tắt"), `settings.shortcuts.global` ("Open BBQOne from
anywhere" / "Mở BBQOne từ bất kỳ đâu"), `settings.shortcuts.unassigned` ("Not set" / "Chưa gán"),
`settings.shortcuts.change` ("Change shortcut…" / "Đổi phím tắt…"), `settings.shortcuts.inApp` ("Inside BBQOne" /
"Trong BBQOne"), và 9 nhãn `shortcuts.search`, `shortcuts.newNote`, `shortcuts.save`, `shortcuts.rename`,
`shortcuts.runCrypto`, `shortcuts.close`, `shortcuts.rail`, `shortcuts.omnibox`, `shortcuts.omniboxCopy`.

## KHÔNG được đổi

`background.ts`; hành vi của `onGlobalKeydown` (X1 chỉ **liệt kê**, không thêm / đổi phím trong app); quyền trong
manifest; README / mô tả Store (thuộc R10).

## Test

| Ca | Kiểm |
|---|---|
| X1.1 | manifest: `commands` chỉ có `_execute_action`, chỉ có `suggested_key` với `default` = `mac` = `Alt+Shift+O`; `permissions` / `optional_permissions` / `host_permissions` / CSP y như 2.3.2 |
| X1.2 | `splitShortcut`: `Alt+Shift+O`, rỗng, `null`, ký hiệu macOS, khoảng trắng |
| X1.3 | `APP_SHORTCUTS` đủ 9 dòng đúng thứ tự; dòng Ctrl+chữ / F2 có nhánh thật trong `onGlobalKeydown`; Ctrl+Enter có trong `AesTool.vue` |
| X1.4 | `ShortcutsSettingsSection.vue`: `SettingsAccordionSection`, `chrome.commands?.getAll`, `GLOBAL_COMMAND`, `splitShortcut`, `<kbd`, `v-for` trên `APP_SHORTCUTS`, mở `chrome://extensions/shortcuts`, có nhánh "chưa gán" |
| X1.5 | `SettingsModal.vue`: `<ShortcutsSettingsSection />` đứng ngay sau `<OmniboxSettingsSection />` |
| X1.6 | i18n: đủ khóa ở en + vi; mọi `labelKey` của bảng có ở cả hai |
| X1.7 | `background.ts` không nghe `chrome.commands.onCommand` (Chrome tự mở popup) |

## Nghiệm thu

Test GREEN · mọi harness khác PASS · `vue-tsc` sạch · build OK, `dist/manifest.json` có `commands`.
**Chromium (Writer):** `chrome.commands.getAll()` trong service worker trả `_execute_action` với `Alt+Shift+O`; Cài đặt ›
Phím tắt hiện 3 phím + 9 dòng (en / vi, sáng / tối), không tràn khung 800 px. **(Sir, tay)** bấm Alt+Shift+O ở một
trang web bất kỳ → popup mở; "Đổi phím tắt…" mở `chrome://extensions/shortcuts`.
