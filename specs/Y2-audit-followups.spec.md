# Y2 — Chỉnh sau audit S3 + SEC15b: đổi mật khẩu sao lưu thay cả cặp khóa, cấu hình hỏng thì dừng (không ghi chữ thường), tự sao lưu lại sau khi bật, hai ca biên của đổi mật khẩu tài khoản

> **Failing test:** `specs/Y2-audit-followups.test.mjs` (≈ 20 s — Argon2id thật). Làm ngay sau S3 (`45ea254`). Nguồn: Writer
> audit trên Chromium (2026-12-23: kịch bản S3 16 / 19) + các điểm Opus 5.6 nêu khi implement S3 và SEC15b.

## Vấn đề và cách sửa

### A. Đổi mật khẩu sao lưu **không** vô hiệu mật khẩu cũ → phải thay cả cặp khóa

`rewrapBackupCrypto` giữ nguyên cặp khóa ECDH, chỉ bọc lại khóa bí mật. Ai có **mật khẩu cũ + một file cũ** (file mang theo
khóa bí mật bọc bằng mật khẩu cũ) lấy được khóa bí mật → giải được **mọi file mới**. Người đổi mật khẩu vì nghi lộ sẽ tưởng
đã an toàn. (Audit Chromium: sau khi đổi, `publicJwk.x` không đổi.)

**Sửa `src/utils/backupCrypto.ts` `rewrapBackupCrypto`** (chữ ký giữ nguyên): kiểm mật khẩu cũ bằng cách giải khóa bí mật
hiện tại (sai → `wrongPassword`; xóa trắng bản thô ngay), rồi **sinh cặp khóa mới** và bọc bằng mật khẩu mới — tức trả về
kết quả của `createBackupCrypto(newPassword, …)`. Tiến độ: nửa đầu cho bước kiểm, nửa sau cho bước tạo. File cũ không bị ảnh
hưởng (mỗi file mang `recipient` riêng của nó) và vẫn mở bằng mật khẩu cũ. Sửa chú thích hàm + `SECURITY.md` (bỏ câu "đổi mật
khẩu không thu hồi mật khẩu cũ", thay bằng: đổi mật khẩu thay cặp khóa — mật khẩu cũ chỉ còn mở được file cũ).

### B. `encryptBackupText` chép nguyên `config.recipient` vào file

Trường lạ trong cấu hình đọc từ kho sẽ đi vào file. **Sửa:** dựng lại `recipient` từ đúng 7 trường (`kdf`, `m`, `t`, `p`,
`salt`, `iv`, `ct`) sau khi qua `parseRecipient` (sai dạng → ném `corrupt`, không ghi file).

### C. Cấu hình mã hóa trong kho bị hỏng → lặng lẽ ghi file **chữ thường**

`readBackupCrypto()` trả `null` cho cả "chưa bật" lẫn "có khóa nhưng sai dạng" → `fileText` ghi chữ thường, tự sao lưu cũng
vậy, không báo gì. (Audit Chromium: đặt `bbqone_backup_crypto = { v: 1, publicJwk: 'hỏng' }` → "Back up now" ra file format 1.)

**Sửa `src/services/backupFile.service.ts`:**

```ts
export type BackupCryptoState = { status: 'off' } | { status: 'on'; config: BackupCryptoConfig } | { status: 'broken' }
/** 'off' = không có khóa trong kho; 'broken' = có khóa nhưng sai dạng (KHÔNG coi là tắt). */
export async function readBackupCryptoState(): Promise<BackupCryptoState>
/** Giữ cho nơi chỉ cần cấu hình hợp lệ: 'on' → config; 'off' / 'broken' → null. */
export async function readBackupCrypto(): Promise<BackupCryptoConfig | null>
/** Lỗi ném khi cần ghi file mà cấu hình mã hóa hỏng. */
export class BackupCryptoBrokenError extends Error {}
```

`fileText`: `'broken'` → `throw new BackupCryptoBrokenError('backup encryption config is broken')` — **không** lùi về chữ
thường. Hệ quả mong muốn: `backupNow` ném (không tải file); `maybeAutoBackup` trả `'failed'` (không tải file, không ghi "đã
kiểm"); `applyRestore` ném **trước khi** xóa / ghi bất cứ khóa nào trong kho (bản an toàn không tạo được thì không khôi phục).

**Giao diện `BackupSettingsSection.vue`:** dùng `readBackupCryptoState()`; trạng thái `'broken'` hiện dòng cảnh báo
`backup.enc.broken` (icon `alert`) kèm hai nút chữ `backup.enc.setup` (đặt lại mật khẩu → tạo cấu hình mới) và
`backup.enc.off`; **không** hiện `backup.warnPlain` lẫn `backup.enc.on`. "Sao lưu ngay" gặp `BackupCryptoBrokenError` → báo
`backup.enc.broken` thay cho `backup.failed`. i18n mới (en + vi):

| Khóa | en | vi |
|---|---|---|
| `backup.enc.broken` | `Backup encryption settings are damaged — backups are paused. Set the password again or turn encryption off.` | `Cấu hình mã hóa sao lưu bị hỏng — đang tạm dừng sao lưu. Hãy đặt lại mật khẩu hoặc tắt mã hóa.` |

### D. Bật / đổi mật khẩu xong, tự sao lưu không ghi lại file hôm nay

Dữ liệu không đổi thì `maybeAutoBackup` bỏ qua → file `bbqone-auto-<thứ>.json` chữ thường của hôm nay nằm lại.
**Sửa `writeBackupCrypto(config)`:** khi `config` khác `null`, sau khi ghi cấu hình thì
`await writeBackupState({ lastBackupDigest: null, lastCheckDay: null })` → lần mở kế tiếp tự sao lưu (nếu đang bật) ghi đè file
của hôm nay bằng bản mã hóa. Tắt mã hóa (`null`) không đụng trạng thái.

### E. Hai ca biên còn lại của đổi mật khẩu tài khoản (`src/services/auth.service.ts`)

1. `adoptSession`: `supabase.auth.setSession` **ném** lỗi (không trả `error`) hiện không được thử lại → bọc `try / catch`, coi
   là một lần hỏng, thử tiếp.
2. Sau khi `probe.auth.updateUser` **thành công**, nếu `probe.auth.getSession()` ném lỗi thì nhánh `catch` đăng xuất client tạm
   — phiên duy nhất còn sống. → Đặt `keepProbe = true` ngay sau khi `updateUser` thành công; `getSession` ném / không có phiên
   → `PasswordChangeError('relogin', PASSWORD_CHANGED_RELOGIN)`, **không** `signOut` client tạm.

## Test cũ đổi có chủ đích (Writer đã sửa sẵn trong commit `docs(Y2)`)

| Test | Trước | Nay |
|---|---|---|
| `S3.9` | `publicJwk` giữ nguyên sau khi đổi mật khẩu | `publicJwk` **đổi** (cặp khóa mới); các kỳ vọng mở file giữ nguyên |
| `S3.12` (đoạn cuối) | khóa hỏng → `readBackupCrypto()` = `null`, `backupNow` ghi format 1 | khóa hỏng → `readBackupCrypto()` vẫn `null` nhưng `backupNow` **ném**, không tải file nào |

## KHÔNG được đổi

Định dạng file `format: 2` (thuật toán, AAD, tên trường — S3.5 vẫn phải giải được bằng Node gốc); `parseBackup`; `createBackupCrypto`
/ `decryptBackupFile` / `detectEncryptedBackup`; `createDetachedAuthClient`; thứ tự gọi của ca đổi mật khẩu thành công; manifest;
`package.json`; các file `specs/`.

## Test

| Ca | Kiểm |
|---|---|
| Y2.1 | `rewrapBackupCrypto` → `publicJwk` **khác** cũ; file mã hóa bằng cấu hình cũ: mở bằng mật khẩu cũ, không mở bằng mật khẩu mới; file mã hóa bằng cấu hình mới: mở bằng mật khẩu mới, **không** mở bằng mật khẩu cũ — kể cả khi kẻ tấn công thay `recipient` của file mới bằng `recipient` cũ (khóa bí mật cũ không khớp cặp khóa mới → `corrupt`) |
| Y2.2 | Sai mật khẩu cũ → `wrongPassword`, không tạo cặp khóa mới (hàm ném trước); mật khẩu mới rỗng → `emptyPassword` |
| Y2.3 | `encryptBackupText` với cấu hình có trường lạ (`recipient.note`, `publicJwk.d`) → file không chứa các trường đó; `recipient` thiếu `salt` → ném `corrupt` |
| Y2.4 | Service: không có khóa → `{ status: 'off' }`; khóa hợp lệ → `'on'`; khóa sai dạng → `'broken'` và `readBackupCrypto()` = `null` |
| Y2.5 | Khóa hỏng: `backupNow` ném `BackupCryptoBrokenError`, **0 file tải**; `maybeAutoBackup` = `'failed'`, 0 file tải, không ghi `lastCheckDay`; `applyRestore` ném, 0 file tải, dữ liệu trong kho **không đổi**, hàng đợi xóa chờ không bị đụng |
| Y2.6 | `writeBackupCrypto(cfg)` đặt lại `lastBackupDigest` + `lastCheckDay` (các trường khác của trạng thái giữ nguyên, `autoOptIn` còn); ngay sau đó `maybeAutoBackup` cùng ngày, dữ liệu không đổi → `'saved'`, file format 2; `writeBackupCrypto(null)` không đụng trạng thái |
| Y2.7 | Giao diện (đọc mã) + i18n: Section dùng `readBackupCryptoState`, có nhánh `'broken'` hiện `backup.enc.broken`; bắt `BackupCryptoBrokenError` khi sao lưu; khóa `backup.enc.broken` có ở en + vi |
| Y2.8 | `adoptSession`: `setSession` **ném** 2 lần rồi được → thành công, 3 lần gọi; ném mãi → `relogin` sau 3 lần |
| Y2.9 | `updateUser` xong mà `probe.getSession()` ném lỗi → `PasswordChangeError` mã `relogin`; client tạm **không** `signOut` |

## Nghiệm thu

Test GREEN · mọi harness PASS (S3, SEC15, SEC15b, B1, B2 vẫn xanh) · `vue-tsc` sạch · build OK · `npm audit` 0. Writer chạy
lại kịch bản Chromium S3 (19 / 19) + hai kịch bản E2E đổi mật khẩu.
