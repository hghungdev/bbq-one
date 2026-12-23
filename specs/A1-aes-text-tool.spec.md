# A1 — Công cụ mã hóa / giải mã văn bản (AES-256-GCM + Argon2id), mục thứ 4 trên thanh dọc

> **Failing test:** `specs/A1-aes-text-tool.test.mjs` (≈ 30 s — mỗi lần dẫn khóa thật ~1 s; cần Node ≥ 24.7).
> **Sir (2026-12-23):** "làm 1 chức năng mã hóa AES Encryption and Decryption, kiểu giống
> https://www.w3schools.com/tools/tool_aes_encrypt.php … và làm tốt hơn"; "mong muốn có 1 chức năng mã hóa loại tốt nhất
> hiện tại … thay vì vào trang thứ 3 thì mình xử lý trên tool của mình".

## Vì sao không chép y công cụ tham khảo

Công cụ tham khảo: AES-256-GCM, khóa từ mật khẩu bằng **PBKDF2-SHA256 150.000 vòng**, chuỗi ra = Base64 của
`salt(16) ‖ iv(12) ‖ ciphertext`. AES-256-GCM là đúng (không ai dò nổi khóa 256 bit); chỗ yếu là bước **mật khẩu →
khóa**: PBKDF2 chạy rất nhanh trên card đồ họa nên mật khẩu người gõ bị đoán offline nhanh. A1 giữ AES-256-GCM và thay
bước dẫn khóa bằng **Argon2id** (OWASP xếp đầu; mỗi lần đoán tốn 64 MiB RAM).

| | Công cụ tham khảo | A1 |
|---|---|---|
| Mã hóa | AES-256-GCM | AES-256-GCM (WebCrypto), AAD `bbqaes:1` gắn phiên bản định dạng |
| Mật khẩu → khóa | PBKDF2-SHA256 150.000 vòng | **Argon2id** 64 MiB · 3 lượt · 1 luồng (`@noble/hashes`, JS thuần) — đo trên máy Sir: 0,9–1,7 s |
| Chuỗi ra | Base64, không ghi phiên bản | `bbqaes:1:` + base64url không đệm (dán vào URL / chat không vỡ; đổi thuật toán sau này = `bbqaes:2:`) |
| Mật khẩu | một ô `password` | ẩn / hiện, **tạo mật khẩu 20 ký tự**, sao chép, cảnh báo mật khẩu ngắn / phổ biến (không chặn) |
| Lỗi | — | phân biệt "không phải chuỗi mã hóa" và "sai mật khẩu hoặc chuỗi đã bị sửa" |
| Riêng tư | trang web có quảng cáo / mã bên thứ ba | chạy trong extension, không mạng, **không lưu gì**, tắt kiểm chính tả của trình duyệt, rời tab là xóa |
| Tương thích | — | **giải được** chuỗi của công cụ tham khảo (tự nhận dạng) |

## Phần A — `src/utils/textCrypto.ts` (mới, thuần: không `chrome.*`, không DOM, không lưu trữ)

Import **duy nhất**: `import { argon2idAsync } from '@noble/hashes/argon2.js'`. Thêm `"@noble/hashes": "^2.5.1"` vào
`dependencies` (`npm install @noble/hashes@^2.5.1` — gói không có phụ thuộc con; commit cả `package-lock.json`).

```ts
export const TEXT_CRYPTO_PREFIX = 'bbqaes:1:'
export const TEXT_CRYPTO_ARGON2 = { memoryKiB: 65536, passes: 3, parallelism: 1 } as const
export const TEXT_CRYPTO_COMPAT_ITERATIONS = 150_000
export const TEXT_CRYPTO_MAX_CHARS = 1_000_000
export type TextCryptoFormat = 'bbq1' | 'compat'
export type TextCryptoErrorCode = 'emptyText' | 'emptyPassword' | 'tooLong' | 'format' | 'auth'
export class TextCryptoError extends Error { readonly code: TextCryptoErrorCode }
export function detectTextCryptoFormat(payload: string): TextCryptoFormat | null
export function encryptText(plaintext: string, password: string, onProgress?: (fraction: number) => void): Promise<string>
export function decryptText(payload: string, password: string, onProgress?: (fraction: number) => void): Promise<{ text: string; format: TextCryptoFormat }>
export function generatePassword(length?: number): string
```

**Định dạng `bbq1`:** `bbqaes:1:` + base64url **không đệm** của `salt(16) ‖ iv(12) ‖ ciphertext ‖ tag(16)`.

- Khóa: `argon2idAsync(UTF-8(password.normalize('NFC')), salt, { m: 65536, t: 3, p: 1, dkLen: 32 })` → `importKey('raw', …,
  'AES-GCM')`, không trích xuất được. Chuẩn hóa NFC để mật khẩu tiếng Việt gõ bằng bộ gõ khác nhau vẫn ra cùng khóa.
- Mã hóa: `crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: UTF-8('bbqaes:1') }, key, UTF-8(plaintext))`.
  Salt + IV lấy mới bằng `crypto.getRandomValues` ở **mỗi** lần mã hóa. Chữ **không** cắt / chuẩn hóa (giữ từng ký tự).
- `onProgress`: chuyển tiếp tiến độ của Argon2id, giá trị 0…1 **không giảm**, gọi lần cuối đúng `1`. Thưa bớt (mỗi ~2 %)
  để không vẽ lại hàng nghìn lần.

**Định dạng `compat` (chỉ giải, không bao giờ ghi):** chuỗi **không tiền tố**, Base64 chuẩn (`+ /`, có đệm) của
`salt(16) ‖ iv(12) ‖ ciphertext ‖ tag(16)`; khóa = PBKDF2-SHA256, `TEXT_CRYPTO_COMPAT_ITERATIONS` vòng, mật khẩu UTF-8
**không** chuẩn hóa, không AAD. (Tham số theo mô tả công khai trên trang tham khảo; không đọc được mã nguồn trang đó →
mục kiểm tay số 9 kiểm bằng chuỗi thật.)

**Nhận dạng — `detectTextCryptoFormat`:** bỏ mọi khoảng trắng / xuống dòng trước (chuỗi dán từ thư hay bị ngắt dòng).
Bắt đầu bằng `bbqaes:1:` + phần sau chỉ gồm `[A-Za-z0-9_-]` + giải ra ≥ 44 byte → `'bbq1'`. Không tiền tố + Base64
chuẩn hợp lệ + ≥ 44 byte → `'compat'`. Còn lại (kể cả `bbqaes:2:…`, tiền tố đúng mà thân có `+` `/`) → `null`.

**Lỗi — luôn ném `TextCryptoError`:**

| code | Khi nào |
|---|---|
| `emptyText` | `encryptText` với chữ rỗng (chuỗi chỉ có khoảng trắng **vẫn** mã hóa) |
| `emptyPassword` | mật khẩu rỗng (mã hóa và giải mã) |
| `tooLong` | chữ dài hơn `TEXT_CRYPTO_MAX_CHARS` |
| `format` | `decryptText` nhận chuỗi `detectTextCryptoFormat` trả `null` — kiểm **trước** mật khẩu, không dẫn khóa |
| `auth` | WebCrypto từ chối (sai mật khẩu / chuỗi bị sửa / thiếu AAD) hoặc kết quả không phải UTF-8 hợp lệ |

**`generatePassword(length = 20)`:** kẹp 12…64; bảng chữ `A-H J-N P-Z a-k m-z 2-9` (bỏ `0 O 1 l I`); lấy từ
`crypto.getRandomValues` bằng lấy mẫu loại bỏ (không lệch); cấm `Math.random`.

## Phần B — Giao diện

### B1. `src/pages/App.vue`

Hiện tại:

```ts
  const activeTab = ref<'notes' | 'bookmarks' | 'calendar'>('calendar')
  /** U16 / U20 / U28: 3 mục chính — trên thanh dọc bên trái, chỉ icon (tên ở tooltip). */
  const HEADER_TABS = [
    { id: 'calendar', label: 'app.tabs.calendar', icon: 'calendar' },
    { id: 'notes', label: 'app.tabs.notes', icon: 'notes' },
    { id: 'bookmarks', label: 'app.tabs.bookmark', icon: 'bookmark' },
  ] as const
```

- Thêm `'crypto'` vào kiểu của `activeTab`; thêm dòng thứ 4 `{ id: 'crypto', label: 'app.tabs.crypto', icon: 'lock' },`
  (icon `lock` đã có trong `components/ui/icons.ts`). Thanh dọc tự vẽ thêm nút (đang `v-for`), ↑ ↓ / Home / End tự bao.
- Thêm `import AesTool from '@/components/tools/AesTool.vue'` và, sau khối Calendar trong `<template v-if="dataReady">`:

```html
          <div v-if="activeTab === 'crypto'" class="shell__grid shell__grid--full">
            <AesTool class="shell__col--full" />
          </div>
```

  Phải là `v-if` (không `v-show`): rời tab = component hủy = chữ + mật khẩu không còn trong trang.
- `onGlobalKeydown`: nhánh Ctrl+F đổi dòng cuối thành `else if (activeTab.value === 'notes') notes.requestSearchFocus()`;
  nhánh Ctrl+N thêm `if (activeTab.value === 'crypto') return` ngay sau `e.preventDefault()` (đang gõ trong công cụ mà
  bấm Ctrl+N không được lặng lẽ tạo ghi chú). Không đổi gì khác trong hàm.

### B2. `src/components/tools/AesTool.vue` (mới)

Vùng nội dung 744 × 541 px (popup 800 × 600), không cuộn ngang; dùng token / lớp có sẵn (`ds.css`, `RetroButton`,
`IconButton`, `AppIcon`) — sáng + tối đều phải đọc được.

```
 MÃ HÓA VĂN BẢN AES                                  [ Mã hóa | Giải mã ]   ← role="tablist"
 ┌ Văn bản cần mã hóa ────────────────┐  ┌ Kết quả mã hóa ───────────── ⧉ ┐
 │ (textarea, tự focus)               │  │ (textarea chỉ đọc)             │
 │                         128 ký tự  │  │                                │
 └────────────────────────────────────┘  └────────────────────────────────┘
 Mật khẩu  [ ••••••••••••••••••• ] 👁 🎲 ⧉
 ⚠ Mật khẩu ngắn hơn 10 ký tự — dễ bị đoán.                 (chỉ khi mã hóa)
 [ Mã hóa ]  [ Xóa ]   ▓▓▓▓▓▓░░░░ (thanh tiến độ khi đang chạy)
 AES-256-GCM · khóa từ mật khẩu bằng Argon2id · chạy trên máy, không gửi đi đâu, không lưu lại · quên mật khẩu là mất.
```

1. **Hai chế độ** `encrypt` / `decrypt` là `role="tablist"` (mỗi nút `role="tab"` + `aria-selected`, ← → chuyển). Mỗi
   chế độ có ô nhập + ô kết quả **riêng**; ô mật khẩu **dùng chung**. Mở công cụ: chế độ Mã hóa, focus ô nhập.
2. **Chạy:** nút chính hoặc **Ctrl / ⌘ + Enter** ở bất kỳ ô nào. Đang chạy (`busy`): nút chính `:disabled`, hiện
   `role="progressbar"` theo `onProgress`, không cho chạy chồng. Xong: kết quả vào ô chỉ đọc bên phải.
3. **Không để kết quả cũ:** sửa ô nhập hoặc mật khẩu sau khi đã có kết quả → xóa kết quả + lỗi của chế độ đó.
4. **Sao chép** (⧉ ở ô kết quả): `copyTextToClipboard` (`utils/clipboard.ts`), nhãn đổi "Đã chép" ~1,5 s. Kết quả rỗng
   → nút mờ.
5. **Mật khẩu:** `:type="showPassword ? 'text' : 'password'"`, `autocomplete="off"`; 👁 ẩn / hiện; 🎲 (chỉ chế độ Mã
   hóa) gọi `generatePassword()`, điền vào ô **và hiện chữ** để Sir thấy; ⧉ chép mật khẩu. Chế độ Mã hóa + mật khẩu
   không rỗng + `secureFolderPasswordIssue(pw)` (`utils/passwordStrength.ts`) khác `null` → dòng cảnh báo
   `crypto.weak.tooShort` / `crypto.weak.common` — **không chặn** nút chạy.
6. **Lỗi** hiện một dòng `role="alert"` dưới ô nhập, theo `TextCryptoError.code` → `crypto.error.<code>`.
7. **Giải mã xong:** dưới kết quả ghi định dạng đã nhận — `crypto.format.bbq1` hoặc `crypto.format.compat`.
8. **Dán nhầm chỗ:** ở chế độ Mã hóa, ô nhập là chuỗi `detectTextCryptoFormat(...) === 'bbq1'` → hiện dòng gợi ý
   `crypto.looksEncrypted` + nút chữ `crypto.switchToDecrypt` (chuyển chế độ, mang chuỗi sang ô nhập Giải mã).
9. **Xóa:** xóa ô nhập + kết quả + lỗi của chế độ hiện tại **và** mật khẩu, focus lại ô nhập.
10. **Riêng tư:** mọi `<textarea>` / `<input>` có `spellcheck="false"` (kiểm chính tả nâng cao của Chrome gửi chữ lên
    Google) + `autocomplete="off"`. Component **không** đụng `chrome.storage`, `localStorage`, `sessionStorage`, mạng,
    store ghi chú, bản nháp; không `console.log` chữ / mật khẩu.
11. Đếm ký tự ở góc ô nhập; quá `TEXT_CRYPTO_MAX_CHARS` → lỗi `tooLong` khi chạy.

### B3. i18n (`src/i18n/en.ts` + `vi.ts`, cùng bộ khóa)

`app.tabs.crypto` ("AES Encrypt" / "Mã hóa AES") và: `crypto.title`, `crypto.mode.encrypt`, `crypto.mode.decrypt`,
`crypto.input.plaintext`, `crypto.input.ciphertext`, `crypto.output.encrypted`, `crypto.output.decrypted`,
`crypto.password`, `crypto.password.show`, `crypto.password.hide`, `crypto.password.generate`, `crypto.password.copy`,
`crypto.run.encrypt`, `crypto.run.decrypt`, `crypto.clear`, `crypto.copy`, `crypto.copied`, `crypto.error.format`,
`crypto.error.auth`, `crypto.error.emptyText`, `crypto.error.emptyPassword`, `crypto.error.tooLong`,
`crypto.weak.tooShort`, `crypto.weak.common`, `crypto.format.bbq1`, `crypto.format.compat`, `crypto.looksEncrypted`,
`crypto.switchToDecrypt`, `crypto.note`. Thêm khóa khác (nhãn thanh tiến độ, đếm ký tự…) được, miễn có ở cả hai file.

- `crypto.error.auth` nói **cả hai** khả năng: en "Wrong password, or the encrypted text was changed." · vi "Sai mật
  khẩu, hoặc chuỗi mã hóa đã bị sửa."
- `crypto.note` phải có chữ `AES-256-GCM`, `Argon2id`, ý "không lưu" (en "never stored" / vi "không lưu") và ý quên mật
  khẩu là không khôi phục được.
- AesTool.vue không viết chữ cứng — mọi nhãn qua `t('crypto.…')`.

## KHÔNG được đổi

- `src/utils/secureCrypto.ts`, thư mục bảo mật, `passwordStrength.ts` (chỉ gọi), `clipboard.ts` (chỉ gọi).
- `public/manifest.json` (không thêm quyền; CSP giữ nguyên — thư viện là JS thuần, không WASM mới), `background.ts`.
- README / mô tả Store / DESIGN / số phiên bản: thuộc spec phát hành R10, **không** sửa ở A1.

## FLAG liên đới

- `specs/U16-header-tabs-outline.test.mjs` (U16.1) đếm đúng 3 mục trong `HEADER_TABS` → **đã đổi có chủ đích sang 4**
  trong commit docs của A1 (RED cho tới khi thêm mục `crypto`).
- Harness cũ nạp `pages/App.vue` có thể báo "Unmocked import … AesTool.vue" → thêm mock theo mẫu sẵn có, không sửa
  assertion.

## Nghiệm thu

`node specs/A1-aes-text-tool.test.mjs` GREEN · mọi harness khác PASS · `npx vue-tsc --noEmit -p tsconfig.app.json` sạch ·
`npm run build` OK · `npm audit --omit=dev` 0.

**Kiểm trên Chromium (Writer chạy khi audit):**

1. Thanh dọc có icon ổ khóa thứ 4, tooltip "Mã hóa AES"; ↑ ↓ đi qua đủ 4 mục.
2. Mã hóa "Xin chào 🔐" → chuỗi `bbqaes:1:…`; mã hóa lại → chuỗi khác; thanh tiến độ chạy, nút khóa khi đang chạy.
3. Chuyển Giải mã, dán chuỗi → đúng chữ gốc, ghi "định dạng BBQOne"; sai mật khẩu → dòng lỗi `auth`.
4. Sửa ô nhập sau khi có kết quả → kết quả biến mất.
5. 🎲 → ô mật khẩu có 20 ký tự và đang hiện chữ; mật khẩu "abc" → cảnh báo nhưng vẫn mã hóa được.
6. Dán chuỗi `bbqaes:1:…` vào ô Mã hóa → gợi ý chuyển Giải mã, bấm → sang chế độ Giải mã có sẵn chuỗi.
7. Sang tab Ghi chú rồi quay lại → mọi ô trống. Ctrl+N trong công cụ → không có ghi chú mới.
8. Trong suốt các bước: `chrome.storage.local` / `session` không có khóa mới, 0 request mạng, console không in chữ /
   mật khẩu; sáng + tối, en + vi không vỡ khung.
9. (Sir) Mã hóa một chuỗi ở trang tham khảo → dán vào Giải mã → ra đúng chữ, ghi "định dạng tương thích".
