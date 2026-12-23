# A2 — Tạo mật khẩu cho trang web từ một mật khẩu gốc (chế độ chính của công cụ) + chỉnh A1 sau audit

> **Failing test:** `specs/A2-site-password.test.mjs` (≈ 25 s; cần Node ≥ 24.7). Làm **sau A1** (`d0aa949`).
> **Sir (2026-12-23):** "Mục đích chức năng sinh ra để mình nhập 1 mật khẩu truyền thống sau đó parse ra mã hóa rồi copy
> paste ô đăng ký các trang web khác chứ không phải login của bbq-one"; "database chưa mã hóa thì liệu dữ liệu password
> lưu lại có an toàn?" → Sir chọn hướng **tạo mật khẩu là chế độ chính, giữ thêm Mã hóa / Giải mã AES**.

## Vì sao AES (A1) không đủ cho việc này

Mã hóa AES-GCM trộn salt + IV ngẫu nhiên → cùng chữ + cùng mật khẩu, mỗi lần ra một chuỗi **khác** (và dài ≥ 70 ký tự).
Dán chuỗi đó làm mật khẩu trang web thì lần sau không tạo lại được, buộc phải lưu chính chuỗi đó. Việc Sir cần là hàm
**tất định**: `mật khẩu gốc + tên trang → luôn cùng một mật khẩu mạnh`, không lưu gì (trả lời luôn câu hỏi Supabase: không
có gì được ghi xuống máy hay gửi lên máy chủ).

## Phần A — `src/utils/sitePassword.ts` (mới, thuần)

Import **duy nhất** `import { argon2idAsync } from '@noble/hashes/argon2.js'`; SHA-256 dùng `crypto.subtle.digest`.

```ts
export const SITE_PASSWORD_VERSION = 1
export const SITE_PASSWORD_ARGON2 = { memoryKiB: 65536, passes: 3, parallelism: 1, bytes: 64 } as const
export const SITE_PASSWORD_SETS = {
  lower: 'abcdefghijklmnopqrstuvwxyz',
  upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
  digits: '0123456789',
  symbols: '!@#$%&*?-_=+',
} as const
export const SITE_PASSWORD_DEFAULTS = { length: 20, counter: 1, lower: true, upper: true, digits: true, symbols: true } as const
export const SITE_PASSWORD_LIMITS = { minLength: 8, maxLength: 64, maxCounter: 9999 } as const
export interface SitePasswordCharsets { lower: boolean; upper: boolean; digits: boolean; symbols: boolean }
export interface SitePasswordOptions extends Partial<SitePasswordCharsets> { master: string; site: string; account?: string; counter?: number; length?: number }
export type SitePasswordErrorCode = 'emptyMaster' | 'emptySite' | 'noCharset' | 'badLength' | 'badCounter'
export class SitePasswordError extends Error { readonly code: SitePasswordErrorCode }
export function normalizeSite(input: string): string
export function normalizeAccount(input: string): string
export function passwordFromEntropy(entropy: Uint8Array, opts: SitePasswordCharsets & { length: number }): string
export function deriveSitePassword(opts: SitePasswordOptions, onProgress?: (fraction: number) => void): Promise<string>
```

### Thuật toán phiên bản 1 — ĐÓNG BĂNG

> Đổi bất kỳ chi tiết nào dưới đây = **mọi mật khẩu người dùng đã đăng ký đổi theo** (họ mất quyền vào tài khoản). Cần
> đổi thì thêm phiên bản 2 song song, không sửa phiên bản 1. Test A2.1 chốt bằng 5 vector cố định.

1. **Chuẩn hóa**
   - `master`: `normalize('NFC')` — **không** cắt khoảng trắng, không đổi hoa / thường.
   - `normalizeSite`: NFC → `trim` → `toLowerCase()` → bỏ tiền tố giao thức `^[a-z][a-z0-9+.-]*://` → cắt từ ký tự `/`,
     `?` hoặc `#` đầu tiên → bỏ **một** `www.` ở đầu → bỏ các dấu `.` ở cuối → gộp mỗi dãy khoảng trắng thành một dấu cách →
     `trim`. (`https://www.Facebook.com/login?x=1` → `facebook.com`; `m.facebook.com` giữ nguyên; `My  Bank` → `my bank`;
     `http://localhost:3000/a` → `localhost:3000`.)
   - `normalizeAccount`: NFC → `trim` → `toLowerCase()`. Bỏ trống = `''`.
2. **Ngữ cảnh:** `flags` = ghép `l` / `u` / `d` / `s` của các bộ ký tự đang bật, theo đúng thứ tự đó (`'luds'` khi bật hết).
   `context = JSON.stringify(['bbqone-site-password', 1, site, account, counter, length, flags])`.
3. **Salt:** `SHA-256(UTF-8(context))` (32 byte).
4. **Khóa:** `argon2idAsync(UTF-8(master), salt, { m: 65536, t: 3, p: 1, dkLen: 64 })` — 64 byte.
5. **Ánh xạ — `passwordFromEntropy`:** coi 64 byte là **một số nguyên không dấu big-endian** `E` (BigInt). `take(n)`: trả
   `E mod n` rồi gán `E = E div n`.
   - `sets` = các bộ đang bật theo thứ tự `lower, upper, digits, symbols`; `alphabet` = nối chúng lại.
   - Lấy `length − sets.length` ký tự: mỗi ký tự `alphabet[take(alphabet.length)]`, nối theo thứ tự lấy.
   - Với **mỗi** bộ trong `sets` (theo thứ tự): một ký tự bắt buộc `set[take(set.length)]`.
   - Chèn lần lượt từng ký tự bắt buộc (theo thứ tự trên) vào vị trí `take(độ dài hiện tại + 1)` (0 = đầu chuỗi).
   - Kết quả luôn có ≥ 1 ký tự của mỗi bộ đang bật — qua được quy định "phải có hoa, thường, số, ký hiệu" của trang web.

**Kiểm đầu vào (theo thứ tự, ném `SitePasswordError`):** `master === ''` → `emptyMaster` · `normalizeSite(site) === ''` →
`emptySite` · không bật bộ nào → `noCharset` · `length` không nguyên hoặc ngoài `[max(8, số bộ bật), 64]` → `badLength` ·
`counter` không nguyên hoặc ngoài `[1, 9999]` → `badCounter`. Bỏ trống tùy chọn = `SITE_PASSWORD_DEFAULTS`.
`onProgress`: như A1 (0…1 không giảm, thưa ~2 %, kết thúc đúng `1`). Sau khi dùng, ghi đè mảng 64 byte bằng 0.

**Vì sao thiết kế vậy:** tên trang + tài khoản + lần đổi + độ dài + bộ ký tự đều nằm trong salt → mỗi trang một mật khẩu
không liên quan nhau, đổi độ dài không cho ra "đoạn đầu" của mật khẩu cũ; Argon2id 64 MiB làm việc đoán ngược mật khẩu gốc
từ một mật khẩu trang bị lộ rất đắt; 512 bit entropy cho tối đa 64 ký tự → độ lệch khi chia lấy dư < 2⁻⁷⁰.

## Phần B — Giao diện

### B1. `src/components/tools/AesTool.vue` — thêm chế độ thứ ba, đứng đầu, mặc định

`const MODES = ['site', 'encrypt', 'decrypt'] as const`; `const mode = ref<Mode>('site')`. Chế độ `site` vẽ
`<SitePasswordPanel v-if="mode === 'site'" />` **thay cho** hai ô chữ + hàng mật khẩu + hàng nút của AES (các phần đó
`v-else`). `v-if` → rời chế độ là mật khẩu gốc biến khỏi trang. Tablist ← → đi vòng qua 3 chế độ. `Pane` / `panes` chỉ
còn cho `encrypt` / `decrypt` như cũ. Tiêu đề + nhãn mục thanh dọc đổi: `crypto.title` và `app.tabs.crypto` = "Passwords &
encryption" / "Mật khẩu & mã hóa"; thêm `crypto.mode.site` = "Site password" / "Mật khẩu trang web". Dòng `crypto.note`
(mô tả AES) chỉ hiện ở hai chế độ AES.

### B2. `src/components/tools/SitePasswordPanel.vue` (mới)

```
 Mật khẩu gốc    [ ••••••••••••••••• ] 👁          ⚠ Mật khẩu gốc ngắn hơn 10 ký tự — nó bảo vệ mọi trang.
 Trang web       [ https://www.Facebook.com/login ]   Sẽ dùng: facebook.com
 Tài khoản       [ (không bắt buộc) email / tên đăng nhập ]
 Độ dài [ 20 ]   [✓] a–z  [✓] A–Z  [✓] 0–9  [✓] !@#      Lần đổi [ 1 ]
 [ Tạo mật khẩu ]  [ Xóa ]   ▓▓▓▓▓░░░ (thanh tiến độ)
 Mật khẩu cho trang này   [ •••••••••••••••••••• ] 👁  ⧉ Sao chép
 20 ký tự · a–z A–Z 0–9 !@# · lần 1
 Cùng mật khẩu gốc + cùng trang + cùng thiết lập → luôn ra đúng mật khẩu này. Không lưu, không gửi đi đâu.
```

`id` cố định (kịch bản kiểm dùng): `sitepw-master`, `sitepw-site`, `sitepw-account`, `sitepw-length`, `sitepw-counter`,
`sitepw-lower`, `sitepw-upper`, `sitepw-digits`, `sitepw-symbols`, `sitepw-output`, nút chính `sitepw-run`.

1. Mở chế độ: focus `sitepw-master`. **Enter** ở bất kỳ ô nhập nào (và Ctrl / ⌘ + Enter) = chạy.
2. Dưới ô Trang web: khi `normalizeSite(site)` khác chữ đang gõ (sau `trim`) và không rỗng → dòng `sitepw.siteNormalized`
   ("Sẽ dùng: {site}") để người dùng thấy đúng cái đem đi tính.
3. Đổi **bất kỳ** ô / lựa chọn nào → xóa mật khẩu đã tạo + lỗi (không để kết quả cũ).
4. Kết quả `sitepw-output`: `readonly`, mặc định **ẩn** (`type="password"`), 👁 hiện / ẩn; ⧉ `copyTextToClipboard`, nhãn
   "Đã chép" ~1,5 s; chưa có kết quả → nút mờ. Dưới kết quả: dòng tóm tắt thiết lập; nếu khác mặc định (độ dài ≠ 20, tắt
   bộ nào, lần đổi ≠ 1, có tài khoản) → thêm `sitepw.nonDefault` ("lần sau phải chọn đúng như vậy mới ra lại mật khẩu
   này").
5. Mật khẩu gốc: `:type="showMaster ? 'text' : 'password'"`, 👁; không rỗng + `secureFolderPasswordIssue(master)` khác
   `null` → cảnh báo `sitepw.weak.tooShort` / `sitepw.weak.common` — **không chặn**.
6. Đang chạy: nút chính `:disabled`, `role="progressbar"`, các ô `readonly` / `disabled`. Lỗi: một dòng `role="alert"`
   theo `SitePasswordError.code` → `sitepw.error.<code>`; lỗi khác → `common.operationFailed`.
7. Độ dài / Lần đổi: `<input type="number">` có `min` / `max` theo `SITE_PASSWORD_LIMITS`; 4 ô `<input type="checkbox">`.
8. **Xóa:** mọi ô về rỗng / mặc định, focus `sitepw-master`.
9. **Riêng tư:** mọi ô chữ `spellcheck="false"` + `autocomplete="off"`; component không đụng `chrome.storage`,
   `localStorage`, `sessionStorage`, mạng, store, bản nháp; không `console.log`. `onBeforeUnmount` xóa mật khẩu gốc + kết
   quả.

### B3. i18n (en + vi, cùng bộ khóa)

`crypto.mode.site`, `sitepw.master`, `sitepw.master.show`, `sitepw.master.hide`, `sitepw.site`, `sitepw.siteNormalized`
(có `{site}`), `sitepw.account`, `sitepw.accountPlaceholder`, `sitepw.length`, `sitepw.counter`, `sitepw.counterHint`
("tăng số này khi cần đổi mật khẩu của riêng trang đó"), `sitepw.set.lower`, `sitepw.set.upper`, `sitepw.set.digits`,
`sitepw.set.symbols`, `sitepw.run`, `sitepw.clear`, `sitepw.output`, `sitepw.output.show`, `sitepw.output.hide`,
`sitepw.copy`, `sitepw.copied`, `sitepw.summary`, `sitepw.nonDefault`, `sitepw.weak.tooShort`, `sitepw.weak.common`,
`sitepw.error.emptyMaster`, `sitepw.error.emptySite`, `sitepw.error.noCharset`, `sitepw.error.badLength`,
`sitepw.error.badCounter`, `sitepw.note`.
`sitepw.note` phải nói: cùng đầu vào → cùng mật khẩu; **không lưu** ("never stored" / "không lưu"); quên mật khẩu gốc thì
không tạo lại được.

## Phần C — Chỉnh A1 sau audit (Writer, 2026-12-23)

1. **`TEXT_CRYPTO_MAX_CHARS` 1.000.000 → 200.000** và thêm `export const TEXT_CRYPTO_MAX_PAYLOAD_CHARS = 810_000`:
   `decryptText` nhận chuỗi (sau khi bỏ khoảng trắng) dài hơn mức này → `tooLong`, kiểm **trước** mọi việc khác. Lý do:
   Opus đo 1 triệu ký tự liền nhau làm ô chữ treo > 115 s; 200.000 ký tự × 3 byte × 4/3 ≈ 800.000 ký tự Base64.
2. **`generatePassword(NaN)`** hiện trả chuỗi rỗng → `length` không hữu hạn thì dùng 20.
3. **Ô chữ mono** (`.aes__text--mono`): thêm `word-break: break-all` — chuỗi `bbqaes:1:…` đang xuống dòng ở dấu `-` trông
   như bị chèn dấu.
4. Quyết định của Opus ở A1 được giữ: sửa mật khẩu xóa kết quả **cả hai** chế độ AES; khi chạy thì khóa tab / Xóa / 🎲.

## Đổi assertion có chủ đích (đã sửa trong commit docs của A2)

- `A1.11`: `TEXT_CRYPTO_MAX_CHARS === 200_000`; thêm ca giải mã chuỗi dài hơn `TEXT_CRYPTO_MAX_PAYLOAD_CHARS` → `tooLong`.
- `A1.13`: thêm `generatePassword(NaN).length === 20`.

## KHÔNG được đổi

`textCrypto.ts` ngoài 2 điểm ở Phần C; định dạng `bbqaes:1:`; manifest; `background.ts`; README / tài liệu Store (R10).

## Nghiệm thu

`node specs/A2-site-password.test.mjs` + `node specs/A1-aes-text-tool.test.mjs` GREEN · mọi harness khác PASS · `vue-tsc`
sạch · build OK · `npm audit --omit=dev` 0.

**Chromium (Writer):** mở mục thứ 4 → chế độ "Mật khẩu trang web", focus ô mật khẩu gốc. `correct horse battery staple`
+ `https://www.Facebook.com/login` → dòng "Sẽ dùng: facebook.com", kết quả (bấm 👁) = `N@@@o%TZ@nQbTQ$f@ti2` — đúng
vector của harness; tạo lại → y hệt; đổi Lần đổi = 2 → `+PDJia*T7NS%Qa_KsC!d`. Sửa bất kỳ ô nào → kết quả biến mất. Bỏ
hết 4 ô bộ ký tự → lỗi `noCharset`. Sao chép → clipboard đúng chuỗi. Sang Mã hóa rồi quay lại → ô mật khẩu gốc trống.
`chrome.storage` không đổi, 0 request, console sạch; en / vi, sáng / tối không tràn 800 × 600. A1: 200.000 ký tự liền
nhau mã hóa + giải mã < 10 s.
