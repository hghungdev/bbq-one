# SEC20c — Lượt chốt: mọi nội dung bí mật trong app đều chép qua `copySecretToClipboard`; `build:store` thất bại thì xóa `dist/` cũ

> **Failing test:** `specs/SEC20c-secret-copy-everywhere.test.mjs`. Bốn điểm Opus nêu sau SEC20b (`b9a6096`), Writer xác nhận.
> Đây là lượt cuối trước khi phát hành 2.4.0 — **không mở rộng thêm phạm vi**.

## 1. Chuỗi bí mật 2FA và recovery key chưa đi qua cơ chế tự xóa

| Chỗ | Hiện tại | Sửa |
|---|---|---|
| `components/account/MfaSettingsSection.vue` › `onCopySecret` | `copyTextToClipboard(enroll.value.secret)` — chuỗi bí mật TOTP bị coi là "không bí mật": không tự xóa, còn **hủy** lần hẹn đang chờ | `copySecretToClipboard(…)`; nhãn "đã chép" giữ 4 giây; cạnh nút hiện `t('crypto.clipboardClears')` trong lúc đó |
| `components/account/AccountEncryptionSetupModal.vue` › `copyRecovery` | gọi thẳng `navigator.clipboard.writeText(recovery.value.display)` — không hẹn, không hủy (tính năng đang ẩn sau cờ `FEATURES.accountEncryptionSettings`, nhưng mã vẫn nằm trong gói) | `await copySecretToClipboard(recovery.value.display)` (bỏ `try / catch` rỗng — hàm này không ném) |

Sau lượt này `navigator.clipboard.writeText` chỉ còn được gọi trong `src/utils/clipboard.ts`.

## 2. `tools/AesTool.vue`: dấu "đã chép" còn hiện khi mật khẩu đã đổi

`setPassword` không xóa `copied` → chép mật khẩu rồi gõ / tạo mật khẩu khác trong 4 giây vẫn thấy dấu ✓ + dòng "tự xóa". Thêm
`copied.value = null` (và hủy `copiedTimer`) trong `setPassword`.

## 3. `npm run build:store` thất bại nhưng `dist/` cũ vẫn nằm đó

Lỗi xảy ra lúc nạp cấu hình nên Vite chưa kịp dọn `dist/` → người bỏ qua dòng lỗi vẫn nén được bản còn wildcard. Trong
`vite.config.ts`, nhánh `mode === 'store'` chưa ghim: **xóa thư mục `dist/`** (`rmSync(…, { recursive: true, force: true })`,
đường dẫn tuyệt đối cạnh `vite.config.ts`) rồi mới `throw`; câu lỗi đổi đoạn cuối thành "… Đã xóa dist/ cũ để tránh nén
nhầm.". `npm run build` thường không xóa gì thêm.

## Tài liệu

`docs/CHROME-STORE-PERMISSIONS.md` (ô `clipboardWrite` / `alarms`): chuỗi bí mật 2FA cũng tự xóa sau 60 giây — sửa câu cho
đúng, giữ mỗi khối < 1.000 ký tự. `docs/DEPLOY-2.4.0.md`: câu về `build:store` thất bại → "dist/ cũ bị xóa". `SECURITY.md`:
một dòng trong mục clipboard.

## KHÔNG được đổi

Thuật toán; `public/manifest.json`; quyền; `clipboard.ts`; `clipboardClear.service.ts`; `build/pinSupabaseCsp.ts`; luồng bật /
tắt 2FA và ceremony mã hóa tài khoản (chỉ đổi đúng lời gọi chép).

## Test

| Ca | Kiểm |
|---|---|
| SEC20c.1 | `MfaSettingsSection.vue`: `copySecretToClipboard(enroll.value.secret)`, không còn `copyTextToClipboard(`; có `crypto.clipboardClears`; thời gian 4000 |
| SEC20c.2 | `AccountEncryptionSetupModal.vue`: `copySecretToClipboard(recovery.value.display)`; cả `src/` chỉ `utils/clipboard.ts` gọi `navigator.clipboard.writeText(` |
| SEC20c.3 | `AesTool.vue` › `setPassword` có `copied.value = null` |
| SEC20c.4 | `vite.config.ts`: nhánh store chưa ghim gọi `rmSync(` **trước** `throw`; import `rmSync` từ `node:fs` |

## Nghiệm thu

Test GREEN · mọi harness PASS · `vue-tsc` sạch · `npm run build` OK → `npm run build:store` (`.env.example`) thất bại **và
`dist/` không còn** → `npm run build` lại OK.
