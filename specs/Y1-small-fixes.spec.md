# Y1 — Lỗi nhỏ + dọn tài liệu trước 2.5.0 (B-1, B-5, dấu "đã chép", Test instructions ≤ 500 ký tự, DESIGN, `.gitattributes`)

> **Failing test:** `specs/Y1-small-fixes.test.mjs`. Thuộc `specs/ROADMAP-Y.md` (2.5.0), làm **sau đợt A** (T5 → SEC17 → T6 →
> T7). Nguồn: `specs/SEC-REDTEAM-2026-12-23.md` › "Lỗi có thể phát sinh" (B-1, B-5) và các mục "Còn mở" của `ROADMAP-X.md`.
> Không mục nào là lỗ hổng; không quyền mới, không đổi dữ liệu đã lưu.

## A. B-1 — màn chào quyết định trước khi kho máy nạp xong

**Hiện tại** — `src/pages/App.vue` `maybeShowWelcome` (gọi ngay sau `hydrateFromCache`):

```ts
    if (
      shouldShowWelcome({
        seen: false,
        signedIn: !isAnonymous.value,
        folderCount: folders.folders.length,
        noteCount: notes.notes.length,
        eventCount: calendarEvents.events.length,
      })
    ) {
```

`folders.folders` / `notes.notes` / `calendarEvents.events` lúc này mới chỉ có dữ liệu từ **cache**; kho máy
(`bbqone_local_folders` / `bbqone_local_notes` / `bbqone_local_calendar_events`) được nạp sau, trong `refreshStoresFromNetwork`.
Hồ sơ có dữ liệu trong kho máy mà cache rỗng (khôi phục dở, kịch bản PoC chỉ gieo kho máy) → vẫn thấy màn chào một lần.

**Sửa:**

1. `src/utils/welcome.ts` (module thuần, **không import**) thêm:

   ```ts
   /** Y1 (B-1): số dòng của một khóa kho máy đọc thẳng từ `chrome.storage.local` — không phải mảng thì coi là 0. */
   export function storedRowCount(value: unknown): number {
     return Array.isArray(value) ? value.length : 0
   }
   ```

2. `App.vue` — import `storedRowCount` (cùng dòng import `shouldShowWelcome`) và `LOCAL_STORAGE_KEYS` từ
   `@/types/localFirst`; trong `maybeShowWelcome`, **sau** dòng `if (r[BBQ_WELCOME_SEEN_KEY] === true) return` và **trước**
   `shouldShowWelcome(`:

   ```ts
       // Y1 (B-1): cache có thể rỗng trong khi kho máy đã có dữ liệu (kho nạp sau) → đếm thẳng trong kho.
       const local = await chrome.storage.local.get([
         LOCAL_STORAGE_KEYS.folders,
         LOCAL_STORAGE_KEYS.notes,
         LOCAL_STORAGE_KEYS.calendarEvents,
       ])
   ```

   và ba dòng đếm thành:

   ```ts
           folderCount: folders.folders.length + storedRowCount(local[LOCAL_STORAGE_KEYS.folders]),
           noteCount: notes.notes.length + storedRowCount(local[LOCAL_STORAGE_KEYS.notes]),
           eventCount: calendarEvents.events.length + storedRowCount(local[LOCAL_STORAGE_KEYS.calendarEvents]),
   ```

   Mọi thứ khác của hàm giữ nguyên (đọc cờ bằng `chrome.storage.local.get(BBQ_WELCOME_SEEN_KEY)`, ghi cờ ngay sau khi quyết —
   X2.3 / A3.1 đang kiểm đúng các chuỗi đó). `shouldShowWelcome` không đổi.

## B. B-5 — gõ độ dài từng chữ số thoáng hiện lỗi

**Hiện tại** — `src/components/tools/RandomPasswordPanel.vue`: `watch(form, generate)`; gõ "3" (để gõ tiếp "32") →
`generate()` ném `badLength` → ô kết quả trống + dòng lỗi đỏ hiện ngay, rồi biến mất khi gõ xong chữ số thứ hai.

**Sửa:** lỗi `badLength` chỉ áp sau **300 ms** không gõ gì thêm; trong lúc chờ giữ nguyên mật khẩu đang hiện (nó vẫn là một
mật khẩu hợp lệ của thiết lập trước). Các lỗi khác (`noCharset`, `tooFewChars`…) vẫn báo ngay như cũ.

```ts
/** Y1 (B-5): đang gõ dở số độ dài ("3" rồi "32") — chờ một nhịp rồi mới báo lỗi độ dài. */
const BAD_LENGTH_DELAY_MS = 300
…
let badLengthTimer: ReturnType<typeof setTimeout> | undefined
…
function generate(): void {
  clearTimeout(copiedTimer)
  clearTimeout(badLengthTimer)
  copied.value = false
  copyFailed.value = false
  const options = { ...form, length: form.length === '' ? NaN : form.length }
  try {
    password.value = generateRandomPassword(options)
    bits.value = randomPasswordBits(options)
    error.value = null
  } catch (e) {
    const code = e instanceof RandomPasswordError ? e.code : 'unknown'
    if (code === 'badLength') {
      badLengthTimer = setTimeout(() => {
        if (unmounted) return
        password.value = ''
        error.value = 'badLength'
      }, BAD_LENGTH_DELAY_MS)
      return
    }
    password.value = ''
    error.value = code
  }
}
```

`onBeforeUnmount` thêm `clearTimeout(badLengthTimer)`. Không đổi `src/utils/randomPassword.ts`.

## C. Dấu "đã chép" còn hiện sau khi nội dung đã đổi

1. `src/components/tools/AesTool.vue` › `clearAll()` gán thẳng `password.value = ''` (không qua `setPassword`) → dấu ✓ "Đã
   chép" của mật khẩu và dòng "clipboard sẽ tự xóa" còn hiện tới hết giờ. Thêm vào `clearAll()` (sau `if (busy.value)
   return`):

   ```ts
     clearTimeout(copiedTimer)
     copied.value = null
   ```

2. `src/components/account/MfaSettingsSection.vue`: chép chuỗi bí mật rồi Hủy → Bật lại trong 4 giây → chuỗi bí mật **mới**
   hiện nhãn "đã chép" dù chưa chép. Thêm (import `watch` từ `vue`), ngay sau khai báo `copiedTimer`:

   ```ts
   // Y1: lượt bật mới / hủy / xác nhận xong → nhãn "đã chép" của chuỗi bí mật cũ không còn đúng.
   watch(enroll, () => {
     clearTimeout(copiedTimer)
     copied.value = false
   })
   ```

## D. Tài liệu

1. `docs/DEPLOY-2.4.0.md` mục **5.5**: ô "Test instructions" của Developer Dashboard giới hạn **500 ký tự** — bản đang ghi dài
   ~870. Thay khối ` ```text ` của mục 5.5 bằng đúng bản dưới (495 ký tự) và thêm ngay dưới tiêu đề mục một dòng:
   `> Ô này giới hạn **500 ký tự** — đừng thêm chữ.`

   ```text
   No account needed.
   1. Click the BBQOne icon. A welcome card appears on a fresh profile; press Esc.
   2. New in 2.4.0: the lock icon on the left rail ("Passwords & encryption").
   - Random: a hidden password is ready (the eye shows it). Copy copies it; the clipboard is cleared after 60 s.
   - From master password: type any password, press Enter.
   - Encrypt / Decrypt: text + password, Ctrl+Enter.
   All local: no network, nothing stored.
   3. Alt+Shift+O opens the popup.
   Permissions unchanged from 2.3.2.
   ```

2. `DESIGN.md` lệch code:
   - popup rộng **800 px** (`src/assets/styles/global.css` › `--popup-width: 800px`), không phải 720: sửa cả 4 chỗ (dòng ~24
     "720×600 px popup", ~120 `min-width: 720px (--popup-min-width)` → `width: 800px (--popup-width)`, ~501 "Verify at
     720×600", ~535 `minWidth: 720px` → `width: 800px`);
   - PIN bookmark đã gỡ từ S3a: bỏ dòng bảng `Bookmark PIN | src/components/bookmarks/BookmarkPinModal.vue` (file không còn);
     dòng "**Settings sections (current):** …" viết lại theo các mục **thật** đang có trong
     `src/components/layout/SettingsModal.vue` (đọc file, liệt kê theo thứ tự hiển thị; không còn "UTC offset", "bookmark
     PIN").
   - Không đổi dòng `version:` (R11 lo), không viết lại phần nào khác.

3. `.gitattributes` (file mới ở gốc repo), đúng 2 dòng:

   ```
   # Y1: mã nguồn luôn LF trong working tree (harness specs/*.test.mjs so chuỗi có \n — CRLF làm ~15 harness FAIL giả trên Windows).
   * text=auto eol=lf
   ```

   Repo vốn lưu LF nên **không file nào đổi nội dung** — `git status` sau khi thêm chỉ được có đúng file này (nếu git báo file
   khác bị đổi → dừng, báo Writer).

Writer đã sửa sẵn trong commit `docs(Y1)`: `specs/REDTEAM-PROFILE.md` ghi ngược chiều `sync-version` (đúng là sửa
`public/manifest.json` rồi chạy `npm run sync-version` để chép sang `package.json` — README đã đúng).

## KHÔNG được đổi

`src/utils/randomPassword.ts`, `src/utils/sitePassword.ts`, `src/utils/textCrypto.ts`; `shouldShowWelcome`; vị trí gọi
`maybeShowWelcome` trong `onMounted`; i18n (không thêm khóa nào); `package.json` / lock; số phiên bản; mọi file `specs/`.

## Test

| Ca | Kiểm |
|---|---|
| Y1.1 | `welcome.ts`: `storedRowCount` — mảng → độ dài; `undefined` / `null` / object / chuỗi → 0; file vẫn không import |
| Y1.2 | **Chạy thật** thân hàm `maybeShowWelcome` cắt từ `App.vue` (transpile, tiêm `chrome.storage` giả + store giả): (a) mọi thứ rỗng → hiện + ghi cờ; (b) RAM rỗng, `bbqone_local_notes` có 1 dòng → **không** hiện, vẫn ghi cờ; (c) chỉ `bbqone_local_calendar_events` có dòng → không hiện; (d) chỉ `bbqone_local_folders` có dòng → không hiện; (e) đã có cờ → không hiện, không đọc thêm; (f) đã đăng nhập → không hiện |
| Y1.3 | `RandomPasswordPanel.vue`: `BAD_LENGTH_DELAY_MS = 300`; `generate()` hủy `badLengthTimer` ở đầu; nhánh `badLength` hẹn `setTimeout(…, BAD_LENGTH_DELAY_MS)` rồi `return` **trước** khi xóa mật khẩu; `onBeforeUnmount` hủy timer |
| Y1.4 | `AesTool.vue` `clearAll()`: có `clearTimeout(copiedTimer)` + `copied.value = null` |
| Y1.5 | `MfaSettingsSection.vue`: `watch(enroll, …)` hủy `copiedTimer` + `copied.value = false`; import `watch` |
| Y1.6 | `DEPLOY-2.4.0.md` mục 5.5: khối `text` ≤ 500 ký tự, còn nhắc `Alt+Shift+O`, `Passwords & encryption`, `60 s`; có dòng nhắc giới hạn 500 |
| Y1.7 | `DESIGN.md`: không còn `720`, `BookmarkPinModal`, `bookmark PIN`, `UTC offset, bookmark`; có `800` |
| Y1.8 | `.gitattributes` có dòng `* text=auto eol=lf` |
| Y1.9 | `specs/REDTEAM-PROFILE.md` ghi đúng chiều `sync-version` (Writer đã sửa — đang PASS) |

## Nghiệm thu

Test GREEN · mọi harness PASS (X2, A3, A4, SEC20, SEC20b, SEC20c vẫn xanh) · `vue-tsc` sạch · `npm run build` OK ·
`npm audit` 0. Writer kiểm trên Chromium: hồ sơ chỉ có `bbqone_local_notes` → không thấy màn chào; hồ sơ trắng → thấy; gõ
"3" rồi "2" cách nhau 100 ms → không lúc nào có `role="alert"`; gõ "3" rồi chờ → lỗi hiện sau ~300 ms; Xóa ở Mã hóa → dấu ✓
biến mất.
