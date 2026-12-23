# A4 — Tạo mật khẩu ngẫu nhiên (chế độ đầu tiên, mặc định của mục Mật khẩu & mã hóa)

> **Failing test:** `specs/A4-random-password.test.mjs`. Làm **sau T4**.
> **Sir (2026-12-23):** "làm thêm giúp 1 option random password giống trang dưới đây … thay vì nhập mật khẩu thì có thể cho
> user random mật khẩu nhanh hơn" — tham khảo https://delinea.com/resources/password-generator-it-tool (ảnh Sir gửi: Password
> Length 16 · Allow Numbers · Allow Uppercase · Exclude Similar (il1Io0O) · Allow Symbols (!@#$%^&*()+) · Allow Lowercase ·
> Exclude Duplicate Characters · Allow Other Symbols (~`[];?,) · nút GENERATE RANDOM PASSWORD).

## Hơn trang tham khảo ở đâu

| | Trang tham khảo | A4 |
|---|---|---|
| Nhanh | bấm nút mới có mật khẩu | **mở chế độ là có sẵn** một mật khẩu; đổi thiết lập là tạo lại ngay; một nút Sao chép |
| Nguồn ngẫu nhiên | không công bố | `crypto.getRandomValues` + lấy mẫu loại bỏ (không lệch); cấm `Math.random` |
| Đủ loại ký tự | không rõ | luôn có ≥ 1 ký tự của **mỗi** bộ đang bật, rồi xáo vị trí |
| Độ mạnh | không hiện | hiện số bit + Yếu / Khá / Mạnh |
| Riêng tư | trang web bên thứ ba | chạy trong extension, không mạng, không lưu |

## Phần A — `src/utils/randomPassword.ts` (mới, thuần, **không import**)

```ts
export const RANDOM_PASSWORD_SETS = {
  lower: 'abcdefghijklmnopqrstuvwxyz', upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', digits: '0123456789', symbols: '!@#$%^&*()+',
} as const
export const RANDOM_PASSWORD_SIMILAR = 'iI1loO0'
export const RANDOM_PASSWORD_DEFAULTS = {
  length: 16, lower: true, upper: true, digits: true, symbols: true, excludeSimilar: true, noDuplicates: false, extra: '',
} as const
export const RANDOM_PASSWORD_LIMITS = { minLength: 8, maxLength: 64, maxExtra: 32 } as const
export interface RandomPasswordOptions { length: number; lower: boolean; upper: boolean; digits: boolean; symbols: boolean; excludeSimilar: boolean; noDuplicates: boolean; extra: string }
export type RandomPasswordErrorCode = 'noCharset' | 'badLength' | 'tooFewChars'
export class RandomPasswordError extends Error { readonly code: RandomPasswordErrorCode }
export function sanitizeExtraSymbols(input: string): string
export function generateRandomPassword(opts?: Partial<RandomPasswordOptions>, randomInt?: (n: number) => number): string
export function randomPasswordBits(opts?: Partial<RandomPasswordOptions>): number
```

- **`sanitizeExtraSymbols`** (ô "Ký hiệu khác"): chỉ giữ **ký hiệu ASCII in được** (mã 0x21–0x7E, không phải chữ / số); bỏ
  khoảng trắng, ký tự ngoài ASCII, ký tự trùng (giữ lần đầu); cắt còn tối đa 32.
- **Các nhóm ký tự:** mỗi bộ đang bật là một nhóm, theo thứ tự `lower, upper, digits, symbols`; bật "loại ký tự dễ nhầm" →
  bỏ các ký tự trong `RANDOM_PASSWORD_SIMILAR` khỏi từng nhóm. Nhóm cuối = `sanitizeExtraSymbols(extra)` **trừ** ký tự đã có ở
  các nhóm trước (không tính hai lần); nhóm rỗng thì bỏ. `alphabet` = nối các nhóm.
- **Kiểm (ném `RandomPasswordError`, theo thứ tự):** không còn nhóm nào → `noCharset` · `length` không nguyên / ngoài
  `[8, 64]` → `badLength` · `noDuplicates` mà `length > alphabet.length` → `tooFewChars`.
- **Tạo:** (1) mỗi nhóm lấy 1 ký tự `nhóm[randomInt(nhóm.length)]`; (2) lấy thêm cho đủ `length` từ `alphabet` (bật
  `noDuplicates` → lấy không hoàn lại, trừ cả các ký tự ở bước 1); (3) **xáo** toàn bộ bằng Fisher–Yates dùng `randomInt`;
  (4) nối lại.
- **`randomInt(n)`** trả số nguyên đều trong `[0, n)`. Mặc định: `crypto.getRandomValues` trên `Uint32Array` + **lấy mẫu loại
  bỏ** (vứt giá trị ≥ bội lớn nhất của `n` dưới 2³² rồi mới `% n`). Tham số thứ 2 để test tiêm nguồn khác; code không được
  gọi `randomInt` với `n < 1`.
- **`randomPasswordBits`:** `floor(length × log2(alphabet.length))`; bật `noDuplicates` → `floor(log2(n × (n−1) × … ×
  (n−length+1)))`. Đầu vào sai → ném cùng lỗi như `generateRandomPassword`.

## Phần B — Giao diện

### B1. `tools/AesTool.vue`

`const MODES = ['random', 'site', 'encrypt', 'decrypt'] as const`; `const mode = ref<Mode>('random')`;
`<RandomPasswordPanel v-if="mode === 'random'" />` (import `@/components/tools/RandomPasswordPanel.vue`). Bốn nút chế độ
phải vừa một hàng ở 744 px, cả tiếng Việt (nhãn ngắn — xem B3). ← → đi vòng qua 4 chế độ.

### B2. `tools/RandomPasswordPanel.vue` (mới)

```
 [ Ngẫu nhiên | Từ mật khẩu gốc | Mã hóa | Giải mã ]
 ┌──────────────────────────────────────────────────────────────┐
 │  g7$Kp2!xQw9&Ln4R                          👁   ⧉ Sao chép   │   ← chữ mono, to, hiện sẵn
 └──────────────────────────────────────────────────────────────┘
 Mạnh · 96 bit                                   [ Tạo mật khẩu khác ]
 Độ dài [ 16 ]   ────●──────────── (thanh kéo 8…64)
 [✓] Chữ thường (abc)      [✓] Ký hiệu (!@#$%^&*()+)
 [✓] Chữ HOA (ABC)         [✓] Loại ký tự dễ nhầm (iI1loO0)
 [✓] Số (0-9)              [ ] Không lặp ký tự
 Ký hiệu khác  [ ~`[];?,            ]  (không bắt buộc)
 Mật khẩu ngẫu nhiên không tạo lại được — hãy lưu nó (Chrome hỏi lưu khi bạn đăng ký). Không lưu trong BBQOne, không gửi đi đâu.
```

`id` cố định: `randpw-output` (ô kết quả, `readonly`), `randpw-run`, `randpw-copy`, `randpw-length`, `randpw-lower`,
`randpw-upper`, `randpw-digits`, `randpw-symbols`, `randpw-similar`, `randpw-unique`, `randpw-extra`.

1. **Mở chế độ là có mật khẩu** (`onMounted` tạo ngay bằng mặc định), focus `randpw-run`. Mật khẩu **hiện sẵn** (mono, cỡ
   chữ lớn hơn chữ thường); 👁 để ẩn / hiện.
2. **Đổi bất kỳ thiết lập nào → tạo lại ngay** (`watch`, không cần bấm). `randpw-run` ("Tạo mật khẩu khác") + phím **Enter**
   ở bất kỳ ô nào = tạo lại.
3. `randpw-copy`: `copyTextToClipboard`, nhãn "Đã chép" ~1,5 s; không có mật khẩu → nút mờ.
4. Độ dài: `<input type="number" id="randpw-length">` (`min` / `max` theo `RANDOM_PASSWORD_LIMITS`) **kèm** một thanh kéo
   `<input type="range">` gắn cùng giá trị. Sáu ô checkbox + ô chữ `randpw-extra` (`maxlength="32"`, placeholder
   `` ~`[];?, ``): chữ gõ vào đi qua `sanitizeExtraSymbols` (ký tự không hợp lệ bị bỏ ngay khi gõ).
5. Thiết lập sai (`noCharset` / `badLength` / `tooFewChars`) → ô kết quả trống + một dòng `role="alert"`
   (`randpw.error.<code>`); nút Sao chép mờ.
6. Dòng độ mạnh: `randpw.strength` (`{bits}`, `{label}`) với nhãn `randpw.strength.weak` (< 50 bit) / `.fair` (50–79) /
   `.strong` (≥ 80).
7. **Riêng tư:** không `chrome.storage` / `localStorage` / `sessionStorage` / mạng / store / `console`; ô chữ
   `spellcheck="false"` + `autocomplete="off"`; `onBeforeUnmount` xóa mật khẩu. Thiết lập **không** nhớ giữa các lần mở
   (nhất quán "không lưu gì").
8. Vừa 744 × 541 px không cuộn; sáng + tối; chỉ token `ds.css`.

### B3. i18n (en + vi, cùng bộ khóa)

`crypto.mode.random` ("Random" / "Ngẫu nhiên"), `randpw.output`, `randpw.run`, `randpw.copy`, `randpw.copied`,
`randpw.length`, `randpw.set.lower`, `randpw.set.upper`, `randpw.set.digits`, `randpw.set.symbols`, `randpw.similar`,
`randpw.unique`, `randpw.extra`, `randpw.strength`, `randpw.strength.weak`, `randpw.strength.fair`, `randpw.strength.strong`,
`randpw.error.noCharset`, `randpw.error.badLength`, `randpw.error.tooFewChars`, `randpw.note`.
`randpw.note`: en "A random password cannot be created again — save it (Chrome offers to save it when you sign up). Not stored
in BBQOne, never sent." · vi "Mật khẩu ngẫu nhiên không tạo lại được — hãy lưu nó (Chrome hỏi lưu khi bạn đăng ký). Không lưu
trong BBQOne, không gửi đi đâu."

## KHÔNG được đổi

`utils/sitePassword.ts`, `utils/textCrypto.ts` (kể cả `generatePassword` của nút 🎲 trong chế độ Mã hóa); manifest;
`background.ts`; tài liệu (R10).

## Nghiệm thu

Test GREEN · mọi harness khác PASS · `vue-tsc` sạch · build OK.
**Chromium (Writer):** mở mục thứ 4 → chế độ "Ngẫu nhiên" đang chọn, ô kết quả đã có 16 ký tự đủ 4 loại; bấm "Tạo mật khẩu
khác" → chuỗi khác; kéo độ dài 32 → tự tạo lại 32 ký tự; bỏ hết 4 bộ → dòng lỗi, nút Sao chép mờ; gõ `~ab[` vào Ký hiệu
khác → ô chỉ còn `~[`; Sao chép → clipboard đúng chuỗi; rời chế độ rồi quay lại → mật khẩu mới, thiết lập về mặc định;
`chrome.storage` không đổi, 0 request, console sạch; en / vi, sáng / tối không tràn 800 × 600.
