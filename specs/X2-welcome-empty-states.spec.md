# X2 — Màn hình chào lần đầu + trạng thái trống có nút hành động

> **Failing test:** `specs/X2-welcome-empty-states.test.mjs`. **Sir (2026-12-23):** chọn "Màn hình chào + trạng thái
> trống" cho 2.4.0. Làm **sau A1, X1** (màn chào nhắc mục Mật khẩu & mã hóa và phím tắt).

## Hiện trạng

Người vừa cài mở popup thấy lịch trống, sang Ghi chú thấy 3 dòng chữ xám, không nút nào ở chỗ mắt đang nhìn:

| Chỗ | Code hiện tại | Chữ |
|---|---|---|
| `layout/Sidebar.vue` (≈ 219) | `<p v-if="folders.folders.length === 0" class="sidebar__empty retro-empty">` | "No folders yet" |
| `layout/NoteList.vue` (≈ 264–274) | `<p v-else-if="!canAddNote && …" class="note-list__empty retro-empty">` / `<p v-else-if="displayedNotes.length === 0" …>` | "Create a folder first…" / "No notes yet" — **cả khi đang tìm mà không ra kết quả** |
| `notes/NoteEditor.vue` (≈ 311) | `<p class="note-editor__empty retro-empty">` | "Select a note to view and edit" |
| `bookmarks/BookmarkTab.vue` (≈ 208) | `<p v-else-if="bm.backups.length === 0" class="bm-tab__empty">` | "No backups yet" |

Không có gì giới thiệu: dùng không cần tài khoản, `bbq` trên thanh địa chỉ, sao lưu ra file, mục Mật khẩu & mã hóa mới.

## Phần A — Trạng thái trống

### A1. `src/components/ui/EmptyState.vue` (mới, dùng chung)

```ts
defineProps<{ icon?: AppIconName; title: string; hint?: string; actionLabel?: string; actionDisabled?: boolean; compact?: boolean }>()
defineEmits<{ action: [] }>()
```

Icon mờ (`AppIcon`, 22 px; `compact` 18 px) · dòng `title` · dòng `hint` nhỏ hơn (nếu có) · nút chữ
`<button type="button" class="ds-text-action empty-state__action">` (nếu có `actionLabel`) phát `action`. Căn giữa trong
cột, lề gọn; `compact` cho cột hẹp (Thư mục ~180 px). Chỉ dùng token `ds.css` (sáng + tối).

### A2. Thay 4 chỗ

| Chỗ | Điều kiện (giữ nguyên) | `EmptyState` |
|---|---|---|
| Sidebar | `folders.folders.length === 0` | `compact` icon `folder` · `sidebar.noFolders` · hint `sidebar.emptyHint` · nút `sidebar.createFirst` → `openCreateFolderModal` (`:action-disabled="busy"`) |
| NoteList — thư mục khóa | như cũ | **giữ nguyên** dòng `notes.folderLocked` |
| NoteList — chưa có / chưa chọn thư mục | `!canAddNote && !notes.searchQuery.trim()` | icon `notes` · chữ như cũ (`notes.createFolderFirst` / `notes.selectFolderFirst`), không nút |
| NoteList — **đang tìm, 0 kết quả** (mới) | `displayedNotes.length === 0 && notes.searchQuery.trim() && !notes.searchLoading` | icon `search` · `notes.noSearchResults` (có `{q}` = chữ đang tìm), không nút |
| NoteList — thư mục trống | `displayedNotes.length === 0` (còn lại) | icon `notes` · `notes.noNotes` · hint `notes.emptyHint` (nhắc Ctrl+N) · nút `notes.createFirst` → `openCreateNoteModal` |
| NoteEditor | `!notesStore.activeNote` | icon `notes` · `editor.noNoteSelected` · hint `editor.emptyHint` (mẹo `bbq` + Space trên thanh địa chỉ), không nút |
| BookmarkTab | `bm.backups.length === 0` | `compact` icon `upload-cloud` · `bookmark.noneYet` · hint `bookmark.emptyHint` · nút `bookmark.backupNow` → **cùng handler** với nút ☁↑ ở đầu cột SAO LƯU |

Icon `folder` chưa có trong `components/ui/icons.ts` → thêm (cùng kiểu nét 24 × 24, `stroke` như các icon khác).
Thứ tự `v-if / v-else-if` trong NoteList: khóa → chưa có thư mục → tìm 0 kết quả → thư mục trống.

## Phần B — Màn hình chào (một lần)

### B1. `src/utils/welcome.ts` (mới, thuần)

```ts
export interface WelcomeState { seen: boolean; signedIn: boolean; folderCount: number; noteCount: number; eventCount: number }
/** Chỉ người vừa cài, chưa đăng nhập, chưa có gì mới thấy màn chào. */
export function shouldShowWelcome(s: WelcomeState): boolean   // !seen && !signedIn && mọi count === 0
```

`src/constants/storage.ts`: `export const BBQ_WELCOME_SEEN_KEY = 'bbqone_welcome_seen'` (kèm chú thích X2).

### B2. `src/pages/App.vue`

Trong `onMounted`, ngay sau `dataReady.value = true` + `applyOmniboxRoute()` (không chặn vẽ):

```ts
    void maybeShowWelcome()
```

```ts
  const showWelcome = ref(false)
  /** X2: màn chào một lần — người đã có dữ liệu / đã đăng nhập (cập nhật từ bản cũ) không thấy, chỉ ghi "đã xem". */
  async function maybeShowWelcome(): Promise<void> {
    const r = await chrome.storage.local.get(BBQ_WELCOME_SEEN_KEY)
    if (r[BBQ_WELCOME_SEEN_KEY] === true) return
    if (shouldShowWelcome({ seen: false, signedIn: !isAnonymous.value, folderCount: folders.folders.length,
      noteCount: notes.notes.length, eventCount: calendarEvents.events.length })) {
      showWelcome.value = true
      return
    }
    await chrome.storage.local.set({ [BBQ_WELCOME_SEEN_KEY]: true })
  }
  async function onWelcomeClose(): Promise<void> {
    showWelcome.value = false
    await chrome.storage.local.set({ [BBQ_WELCOME_SEEN_KEY]: true })
  }
```

Template (cuối khung, cạnh các hộp thoại khác): `<WelcomeCard v-if="showWelcome" @close="onWelcomeClose" />`.
Mở popup qua thanh địa chỉ / `?restore=` (route có query) → **không** hiện màn chào ở lần đó (đừng chắn việc người dùng
đang làm): kiểm `Object.keys(route.query).length === 0` trước khi gọi, hoặc trong hàm.

### B3. `src/components/ui/WelcomeCard.vue` (mới)

Hộp thoại theo đúng khuôn `QuickCreateModal.vue` (Teleport `body`, lớp nền `bbqone-overlay`, `role="dialog"`
`aria-modal="true"`, `aria-labelledby` tiêu đề; nền `@mousedown.self.prevent` — **không** đóng khi bấm nền (U31); **Esc**
và ✕ đóng (U29: Esc chỉ đóng lớp trong cùng); mở ra focus nút chính). Rộng ≤ 460 px, không cuộn ở 800 × 600.

```
 Chào mừng đến BBQOne                                     ✕
 ─────────────────────────────────────────────────────────
 🗄  Dùng ngay, không cần tài khoản — mọi thứ nằm trên máy này.
 ☰  Lịch · Ghi chú · Bookmark · Mật khẩu & mã hóa ở thanh bên trái.
 🔍  Gõ "bbq" + dấu cách trên thanh địa chỉ để tìm ghi chú.
 ⌨  Alt+Shift+O mở BBQOne từ bất kỳ đâu (đổi trong Cài đặt › Phím tắt).
 ☁  Sao lưu ra file trong Cài đặt; đăng nhập nếu muốn đồng bộ nhiều máy.
                                              [ Bắt đầu ]
```

5 dòng = `v-for` trên mảng `{ icon, textKey }` (`welcome.tip.local`, `welcome.tip.sections`, `welcome.tip.omnibox`,
`welcome.tip.shortcut`, `welcome.tip.backup`); tiêu đề `welcome.title`; nút `welcome.start` (primary). Phát `close`.
Phím tắt trong dòng 4 lấy từ `DEFAULT_GLOBAL_SHORTCUT` (`constants/shortcuts.ts`, X1) qua tham số `{shortcut}` của chuỗi
i18n — không viết cứng.

### B4. i18n (en + vi)

`sidebar.emptyHint`, `sidebar.createFirst`, `notes.emptyHint`, `notes.createFirst`, `notes.noSearchResults`,
`editor.emptyHint`, `bookmark.emptyHint`, `welcome.title`, `welcome.start`, 5 khóa `welcome.tip.*`.
`notes.noSearchResults`: en `No notes match “{q}”` · vi `Không có ghi chú nào khớp “{q}”`.

## KHÔNG được đổi

Điều kiện hiện / ẩn của các dòng trống cũ (chỉ đổi cách vẽ + tách ca "tìm 0 kết quả"); luồng tạo thư mục / ghi chú /
sao lưu (nút mới gọi **đúng handler đang có**); `background.ts`; manifest. Màn chào **không** tự tạo dữ liệu mẫu.

## Test

| Ca | Kiểm |
|---|---|
| X2.1 | `shouldShowWelcome`: chỉ `true` khi chưa xem + chưa đăng nhập + 0 thư mục / ghi chú / sự kiện (7 tổ hợp) |
| X2.2 | `BBQ_WELCOME_SEEN_KEY === 'bbqone_welcome_seen'` |
| X2.3 | App.vue: `maybeShowWelcome` đọc khóa, có dữ liệu / đã đăng nhập → ghi "đã xem" mà không hiện; `<WelcomeCard v-if="showWelcome" @close="onWelcomeClose" />`; đóng → ghi khóa; route có query → không hiện |
| X2.4 | WelcomeCard.vue: `role="dialog"` + `aria-modal`, Esc đóng, nền không đóng (`@mousedown.self.prevent`, không `@click.self`), 5 mẹo `v-for`, dùng `DEFAULT_GLOBAL_SHORTCUT`, không chữ cứng |
| X2.5 | EmptyState.vue: props + emit `action`, nút `type="button"` chỉ khi có `actionLabel` |
| X2.6 | Sidebar / NoteList / NoteEditor / BookmarkTab dùng `<EmptyState`; nút gọi `openCreateFolderModal` / `openCreateNoteModal` / handler sao lưu; NoteList có ca `notes.noSearchResults`; dòng `notes.folderLocked` còn |
| X2.7 | i18n đủ khóa ở en + vi; `notes.noSearchResults` có `{q}`; `welcome.tip.sections` nhắc mật khẩu; `welcome.tip.shortcut` có `{shortcut}`; icon `folder` có trong `icons.ts` |

## Nghiệm thu

Test GREEN · mọi harness khác PASS · `vue-tsc` sạch · build OK.
**Chromium (Writer), hồ sơ mới tinh, không đăng nhập:** mở popup → màn chào; bấm nền → còn; Esc → đóng, mở lại popup →
không hiện nữa (`bbqone_welcome_seen: true`). Ghi chú: "Tạo thư mục đầu tiên" → hộp tạo thư mục; tạo xong → cột Ghi chú
có nút "Tạo ghi chú đầu tiên" → hộp tạo ghi chú; tìm "zzz" → "Không có ghi chú nào khớp “zzz”". Bookmark: "Sao lưu ngay"
trong ô trống → có 1 bản sao lưu. Hồ sơ đã có ghi chú (kho kiểu 2.3.2, chưa có khóa) → **không** hiện màn chào, khóa
được ghi. en / vi, sáng / tối; không lỗi console.
