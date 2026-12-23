# SEC20b — Sau audit SEC20: hủy hẹn xóa khi chép thứ không bí mật, dòng báo 4 giây, build phát hành bắt buộc ghim CSP

> **Failing test:** `specs/SEC20b-clipboard-cancel-store-build.test.mjs`. Writer audit `a05bf39` (2026-12-23): SEC20 đạt 20 / 20
> mục PoC trên Chromium + toàn bộ kịch bản hồi quy. Ba điểm dưới đây do Opus nêu trong báo cáo, Writer xác nhận cần sửa trước
> khi phát hành.

## 1. Xóa "mù" đang xóa oan thứ vừa chép sau đó (lỗi do SEC-23 sinh ra)

**Kịch bản thật:** chế độ Mã hóa → chép **mật khẩu** (hẹn xóa 60 giây) → chép **chuỗi đã mã hóa** để gửi đi → 60 giây sau
lần chép mật khẩu, chuỗi đã mã hóa bị ghi đè bằng dấu cách.

**Sửa — BBQOne chép thứ gì KHÔNG bí mật thì hủy lần hẹn đang chờ** (lúc đó clipboard không còn giữ bí mật nữa):

- `src/services/clipboardClear.service.ts` thêm:

  ```ts
  export const CLIPBOARD_CLEAR_CANCEL_MESSAGE = 'cancel-clipboard-clear'
  export function isCancelClipboardClearMessage(msg: unknown): boolean
  export async function cancelClipboardClear(): Promise<void>          // service worker: chrome.alarms.clear(CLIPBOARD_CLEAR_ALARM)
  export async function requestClipboardClearCancel(): Promise<void>   // trang: chrome.runtime.sendMessage({ type }); nuốt lỗi
  ```

- `src/utils/clipboard.ts`: tách phần ghi clipboard hiện có thành hàm nội bộ `writeToClipboard(text)` (không export, thân
  y như `copyTextToClipboard` bây giờ). Rồi:
  - `copyTextToClipboard(text)` = `writeToClipboard(text)`; thành công → `void requestClipboardClearCancel()`.
  - `copySecretToClipboard(text)` = `writeToClipboard(text)`; thành công → `void requestClipboardClear()`.
  - Chép **thất bại** → không gọi cái nào. Chữ ký + giá trị trả về hai hàm export không đổi (mọi nơi đang gọi giữ nguyên).
- `src/background.ts`: `onMessage` thêm nhánh `isCancelClipboardClearMessage(msg)` → `await cancelClipboardClear()` →
  `sendResponse({ ok: true })` (trước nhánh "Unknown message type"); nhánh thanh địa chỉ Alt+Enter (chép ghi chú qua
  `copyViaOffscreen`) chép thành công → `void cancelClipboardClear()`. Nhánh alarm (ghi đè dấu cách) không đổi.

## 2. Dòng "Clipboard tự xóa sau 60 giây" hiện quá ngắn

Đang dùng chung 1,5 giây với nhãn "Đã chép". Ở cả ba panel (`RandomPasswordPanel`, `SitePasswordPanel`, `AesTool`): thêm
`const SECRET_COPIED_MS = 4000` và dùng nó cho thời gian hiện nhãn + dòng báo **khi vừa chép bí mật**; chép chuỗi đã mã hóa
giữ `COPIED_MS` 1,5 giây.

## 3. Build phát hành phải ghim được CSP, không thì dừng

`npm run build` với `.env` sai chỉ in cảnh báo → vẫn có thể nén nhầm bản còn wildcard.

- `package.json` › `scripts`: thêm `"prebuild:store": "node scripts/sync-extension-version.mjs"` và
  `"build:store": "vue-tsc -b && vite build --mode store"`. (`--mode store` vẫn đọc `.env`; `import.meta.env.PROD` vẫn `true`.)
- `vite.config.ts`: `mode === 'store'` mà `!csp.pinned` → `throw new Error(…)` có chữ `build:store` và `VITE_SUPABASE_URL`
  (build dừng, không sinh gói). `npm run build` thường giữ hành vi cảnh báo như SEC-22.
- `docs/DEPLOY-2.4.0.md` mục 2: lệnh build đổi thành `npm run build:store` (kèm một câu: lệnh này dừng nếu CSP chưa ghim).
  README bảng Scripts thêm dòng `npm run build:store`. `SECURITY.md` mục CSP thêm một câu.

## Đổi assertion có chủ đích (Writer đã sửa trong commit docs)

`SEC20.9a`: `copySecretToClipboard` nay gọi `writeToClipboard(text)` (trước: `copyTextToClipboard(text)`).

## KHÔNG được đổi

Thuật toán (`sitePassword.ts`, `textCrypto.ts`, `randomPassword.ts`); `public/manifest.json`; quyền; `build/pinSupabaseCsp.ts`;
chữ ký `copyTextToClipboard` / `copySecretToClipboard`; hành vi `npm run build` thường.

## Test

| Ca | Kiểm |
|---|---|
| SEC20b.1 | `clipboardClear.service` (chạy thật, `chrome` giả): `cancelClipboardClear` → `alarms.clear('bbqone-clipboard-clear')`; `requestClipboardClearCancel` gửi `{ type: 'cancel-clipboard-clear' }`, nuốt lỗi; `isCancel…` |
| SEC20b.2 | `clipboard.ts` (chạy thật, `navigator` + dịch vụ giả): chép thường thành công → **hủy** hẹn, không hẹn; chép bí mật thành công → **hẹn**, không hủy; chép thất bại → không gọi gì |
| SEC20b.3 | `background.ts`: nhánh message hủy (trước "Unknown message type"); Alt+Enter thanh địa chỉ chép xong → `cancelClipboardClear()` |
| SEC20b.4 | Ba panel: `SECRET_COPIED_MS = 4000`, dùng cho lần chép bí mật |
| SEC20b.5 | `package.json` có `build:store` + `prebuild:store`; `vite.config.ts` ném lỗi khi `mode === 'store'` mà chưa ghim; DEPLOY + README dùng `npm run build:store` |

## Nghiệm thu

Test GREEN · mọi harness PASS · `vue-tsc` sạch · `npm run build` (`.env.example`) OK + cảnh báo GIỮ · `npm run build:store`
(`.env.example`) **thất bại** có thông báo rõ · `VITE_SUPABASE_URL=https://abcdefghijklmnopqrst.supabase.co npm run build:store`
OK + dòng "ghim".
**Chromium (Writer):** Mã hóa → chép mật khẩu (có alarm) → chép chuỗi đã mã hóa → **alarm biến mất**, clipboard còn chuỗi đã
mã hóa; chép mật khẩu ngẫu nhiên → dòng báo còn hiện sau 3 giây.
