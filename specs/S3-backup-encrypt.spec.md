# S3 — File sao lưu mã hóa bằng mật khẩu (SEC-3): tự sao lưu không cần hỏi mật khẩu, khôi phục chỉ cần file + mật khẩu

> **Failing test:** `specs/S3-backup-encrypt.test.mjs` (≈ 25 s — nhiều lần Argon2id thật; cần Node ≥ 24.7).
> Nguồn: `specs/SEC-REDTEAM-2026-10-29.md` › SEC-3 và `specs/ROADMAP-SEC.md` mục 6. Thuộc `specs/ROADMAP-Y.md` (2.5.0), làm
> sau SEC15. **Không quyền mới** (`downloads` sẵn có), không migration, không gửi gì lên Supabase.
> Sir chốt gói đề xuất (2026-12-23): mã hóa là **tùy chọn, mặc định tắt**; dòng cảnh báo "file là chữ thường" sẵn có được
> gắn thêm nút đặt mật khẩu (không bật hộp nhắc).

## Vấn đề

File sao lưu B1 (`Tải xuống/bbqone-backup-*.json`, `Tải xuống/bbqone-before-restore-*.json`, và bản tự động `Tải xuống/BBQOne/bbqone-auto-<thứ>.json`) là chữ thường: thư mục Tải xuống hay được đồng bộ lên OneDrive / Google
Drive, mã độc đánh cắp file nhắm vào đó. Tự sao lưu chạy lúc mở popup nên **không thể hỏi mật khẩu mỗi lần**, mà cất khóa đối
xứng trong kho máy thì kẻ lấy được kho lấy luôn khóa.

## Thiết kế — mã hóa khóa công khai (ECIES), không thêm thư viện

| Việc | Cần mật khẩu? | Cách làm |
|---|---|---|
| Bật mã hóa | có (đặt 2 lần) | sinh cặp khóa **ECDH P-256**; khóa công khai lưu thường; khóa bí mật (PKCS#8) mã hóa AES-256-GCM, khóa dẫn từ mật khẩu bằng **Argon2id** (64 MiB · 3 lượt · 1 luồng — cùng tham số `TEXT_CRYPTO_ARGON2`) |
| Mỗi lần sao lưu (tay / tự động / bản an toàn trước khi khôi phục) | **không** | sinh cặp khóa tạm → ECDH với khóa công khai → HKDF-SHA256 → AES-256-GCM; nén gzip trước khi mã hóa |
| Khôi phục | có | giải khóa bí mật **đi kèm trong file** → ECDH → giải mã → giải nén có trần → `parseBackup` **y như cũ** |

File mang theo bản khóa bí mật đã mã hóa (`recipient`) nên khôi phục ở máy khác chỉ cần file + mật khẩu.

### Định dạng file mã hóa (`format: 2`)

```json
{
  "app": "bbqone",
  "format": 2,
  "exported_at": "2026-12-23T10:00:00.000Z",
  "app_version": "2.5.0",
  "enc": {
    "alg": "ECDH-P256+HKDF-SHA256+A256GCM",
    "zip": "gzip",
    "epk": { "kty": "EC", "crv": "P-256", "x": "…", "y": "…" },
    "iv": "<base64 12 byte>",
    "recipient": { "kdf": "argon2id", "m": 65536, "t": 3, "p": 1, "salt": "<base64 16 byte>", "iv": "<base64 12 byte>", "ct": "<base64>" }
  },
  "ct": "<base64>"
}
```

- Bản rõ được mã hóa = **nguyên chuỗi** `serializeBackup(buildBackup(…))` (một file `format: 1` hoàn chỉnh) → UTF-8 → gzip.
- Không có `counts` ở lớp ngoài (lộ quy mô dữ liệu). Base64 **chuẩn có đệm** (`btoa`).
- Khóa nội dung: `bits = ECDH(khóa bí mật tạm, khóa công khai)` (256 bit) → `HKDF-SHA256(bits, salt = rỗng, info = UTF-8
  "bbqone-backup:2")` → khóa AES-256-GCM; `iv` 12 byte ngẫu nhiên; AAD = UTF-8 `"bbqone-backup:2"`; `ct` gồm cả thẻ 16 byte.
- `recipient`: khóa = `Argon2id(mật khẩu chuẩn hóa NFC → UTF-8, salt 16 byte, m = 65536 KiB, t = 3, p = 1, 32 byte)`;
  `ct` = AES-256-GCM(PKCS#8 của khóa bí mật, iv 12 byte, AAD = UTF-8 `"bbqone-backup-key:1"`).
- `epk` chỉ gồm 4 trường `kty` / `crv` / `x` / `y` (không bao giờ có `d`).

### Trạng thái lưu trên máy

`chrome.storage.local` khóa mới `BBQ_BACKUP_CRYPTO_KEY = 'bbqone_backup_crypto'` (`src/constants/storage.ts`):

```ts
{ v: 1, publicJwk: { kty, crv, x, y }, recipient: { kdf, m, t, p, salt, iv, ct } }
```

Có khóa này = mã hóa đang bật. Mật khẩu và khóa bí mật dạng thô **không bao giờ** được lưu, không ghi log.

## Code

### A. Mới: `src/utils/backupCrypto.ts` — module thuần (không DOM, không `chrome.*`, không log)

Chỉ import `argon2idAsync` từ `@noble/hashes/argon2.js` và hằng số `BACKUP_APP`, `BACKUP_MAX_BYTES` từ `./backupFile`.

```ts
export const BACKUP_ENC_FORMAT = 2
export const BACKUP_ENC_ALG = 'ECDH-P256+HKDF-SHA256+A256GCM'
export const BACKUP_KDF = { kdf: 'argon2id', m: 65536, t: 3, p: 1 } as const

export interface BackupRecipient { kdf: 'argon2id'; m: number; t: number; p: number; salt: string; iv: string; ct: string }
export interface BackupPublicJwk { kty: 'EC'; crv: 'P-256'; x: string; y: string }
export interface BackupCryptoConfig { v: 1; publicJwk: BackupPublicJwk; recipient: BackupRecipient }
export interface EncryptedBackupFile {
  app: 'bbqone'; format: 2; exported_at: string; app_version: string
  enc: { alg: string; zip: 'gzip'; epk: BackupPublicJwk; iv: string; recipient: BackupRecipient }
  ct: string
}
export type BackupCryptoErrorCode = 'emptyPassword' | 'wrongPassword' | 'corrupt' | 'unsupported' | 'tooLarge'
export class BackupCryptoError extends Error { readonly code: BackupCryptoErrorCode }

/** Bật mã hóa: sinh cặp khóa, bọc khóa bí mật bằng mật khẩu. ~1–2 s (Argon2id). */
export async function createBackupCrypto(password: string, onProgress?: (f: number) => void): Promise<BackupCryptoConfig>
/** Đổi mật khẩu: giải khóa bí mật bằng mật khẩu cũ, bọc lại bằng mật khẩu mới (salt + iv mới). Cặp khóa giữ nguyên. */
export async function rewrapBackupCrypto(config: BackupCryptoConfig, oldPassword: string, newPassword: string, onProgress?: (f: number) => void): Promise<BackupCryptoConfig>
/** Mã hóa một file sao lưu (chuỗi JSON format 1). KHÔNG cần mật khẩu. */
export async function encryptBackupText(plainJson: string, config: BackupCryptoConfig, meta: { exportedAt: string; appVersion: string }): Promise<string>
/** `null` nếu không phải file mã hóa của BBQOne (không ném lỗi); không kiểm sâu. */
export function detectEncryptedBackup(text: string): EncryptedBackupFile | null
/** Giải mã → chuỗi JSON format 1. `maxBytes` mặc định `BACKUP_MAX_BYTES`. */
export async function decryptBackupFile(file: EncryptedBackupFile, password: string, opts?: { maxBytes?: number; onProgress?: (f: number) => void }): Promise<string>
```

Quy tắc bắt buộc:

1. **Kiểm cấu trúc TRƯỚC khi chạy Argon2id** (file là dữ liệu ngoài — tham số do kẻ tấn công chọn có thể đòi 4 GB RAM):
   `enc.alg` phải đúng `BACKUP_ENC_ALG`, `enc.zip === 'gzip'`, `recipient.kdf === 'argon2id'` và `m` / `t` / `p` **đúng
   bằng** `BACKUP_KDF` → sai: `unsupported`. `salt` giải Base64 đúng 16 byte, hai `iv` đúng 12 byte, `recipient.ct` 17–1024
   byte, `ct` ≥ 17 byte, `epk` là object có đúng `kty: 'EC'`, `crv: 'P-256'`, `x` / `y` là chuỗi Base64url 43 ký tự → sai:
   `corrupt`. Mật khẩu rỗng → `emptyPassword`.
2. Giải `recipient.ct` thất bại (sai mật khẩu **hoặc** bị sửa) → `wrongPassword`. Giải `ct` thất bại, `importKey` thất bại,
   gzip hỏng → `corrupt`.
3. **Giải nén có trần:** đọc `DecompressionStream('gzip')` từng khúc, cộng dồn byte; vượt `maxBytes` → hủy stream, ném
   `tooLarge` (chống "bom nén"). Không gom vào một `Response.arrayBuffer()` rồi mới đo.
4. `epk` ghi ra và `publicJwk` lưu lại chỉ lấy 4 trường `kty` / `crv` / `x` / `y` từ `exportKey('jwk')` (bỏ `ext`, `key_ops`).
   Khi đọc `epk` từ file cũng chỉ lấy 4 trường đó (bỏ mọi trường lạ, kể cả `d`).
5. Mỗi lần mã hóa: cặp khóa tạm mới + `iv` mới (`crypto.getRandomValues`). Khóa bí mật tạm tạo `extractable: false`.
6. Mật khẩu: `password.normalize('NFC')` rồi UTF-8. Argon2id chạy bằng `argon2idAsync` (có `onProgress`, nhường luồng như
   `textCrypto.ts`).
7. `detectEncryptedBackup`: `JSON.parse` trong `try`; trả object khi `app === 'bbqone'`, `format === 2`, `enc` và `ct` có
   mặt; còn lại `null`. Không sửa `parseBackup`.

### B. `src/utils/backupFile.ts`

`export` hằng số `BACKUP_APP` nếu chưa export. **Không đổi gì khác** — `BACKUP_FORMAT` vẫn `1`, `parseBackup` vẫn trả
`newer_format` cho file `format: 2` (bản ≤ 2.4.0 gặp file mã hóa sẽ báo "file do bản mới hơn tạo" — đúng mong đợi).

### C. `src/services/backupFile.service.ts`

```ts
export async function readBackupCrypto(): Promise<BackupCryptoConfig | null>   // khóa hỏng / sai dạng → null
export async function writeBackupCrypto(config: BackupCryptoConfig | null): Promise<void>   // null = xóa khóa (tắt mã hóa)
```

Thêm một hàm nội bộ dùng chung cho cả ba đường ghi file:

```ts
/** S3: có cấu hình mã hóa → file format 2; không → chữ thường như cũ. */
async function fileText(data: BackupData, now: Date): Promise<string> {
  const plain = serializeBackup(buildBackup(data, { appVersion: appVersion(), now }))
  const cfg = await readBackupCrypto()
  return cfg ? encryptBackupText(plain, cfg, { exportedAt: now.toISOString(), appVersion: appVersion() }) : plain
}
```

`backupNow`, `maybeAutoBackup` và bản an toàn `before-restore` trong `applyRestore` đều ghi `await fileText(…)`. Tên file,
`conflictAction`, cách tính `backupDigest` (trên dữ liệu rõ), `writeBackupState` **giữ nguyên**. `backupNow` trả thêm
`encrypted: boolean`.

### D. `src/components/backup/BackupSettingsSection.vue` + component mới `BackupEncryptPanel.vue`

1. Dòng cảnh báo cuối mục (`backup.warnPlain`) chỉ hiện khi **chưa** bật mã hóa, kèm nút chữ `backup.enc.setup`
   ("Đặt mật khẩu để mã hóa…"). Đã bật → thay bằng dòng `backup.enc.on` (icon `lock`) + hai nút chữ `backup.enc.change` /
   `backup.enc.off`.
2. `BackupEncryptPanel.vue` (hiện ngay trong mục, không phải hộp nổi) có 3 chế độ `setup` / `change` / `off`:
   (panel tự gọi `createBackupCrypto` / `rewrapBackupCrypto` / `writeBackupCrypto` rồi phát sự kiện `done` cho mục cha nạp lại trạng thái; mọi ô mật
   khẩu là thẻ tự đóng `<input … />` hoặc `<RetroInput … />` với thuộc tính **tĩnh** `type="password"` — không làm nút hiện mật khẩu)
   - `setup`: hai ô mật khẩu (`type="password"`, `autocomplete="new-password"`, `spellcheck="false"`), kiểm bằng
     `secureFolderPasswordIssue` (≥ 10 ký tự, chặn mật khẩu phổ biến — `utils/passwordStrength.ts`) + hai ô phải khớp; cảnh
     báo đỏ `backup.enc.forgetWarn` ("Quên mật khẩu này thì file đã mã hóa không mở được — BBQOne không khôi phục được") và ô
     tick `backup.enc.understand` bắt buộc; nút chính khóa tới khi hợp lệ; đang chạy hiện tiến độ (như `AesTool`).
   - `change`: mật khẩu cũ + mật khẩu mới ×2 → `rewrapBackupCrypto`; sai mật khẩu cũ → `backup.enc.err.wrongPassword`. Ghi
     chú `backup.enc.changeNote`: file đã tạo trước đó vẫn mở bằng mật khẩu **cũ**.
   - `off`: hỏi lại một lần (`RetroConfirm`, không cần mật khẩu) → `writeBackupCrypto(null)`.
   - Xong / Hủy → xóa mọi ô mật khẩu khỏi RAM (`ref` về `''`); `onBeforeUnmount` cũng xóa.
3. Khôi phục — `onFileChange` sau khi đọc `text`:

   ```ts
   const encrypted = detectEncryptedBackup(text)
   if (encrypted) { pendingEncrypted.value = { file: encrypted, name: file.name }; return }   // mở hộp hỏi mật khẩu
   ```

   Hộp hỏi mật khẩu (`RetroConfirm` có ô `type="password"` `autocomplete="off"`; Enter = xác nhận): gọi
   `decryptBackupFile(…)` → được chuỗi → đi tiếp **đúng đường cũ** `parseBackup(plain, sanitizeNoteHtml)` → xem trước → xác
   nhận 2 lần. Lỗi: `wrongPassword` → báo trong hộp, cho gõ lại; `corrupt` / `unsupported` / `tooLarge` → đóng hộp, báo
   `backup.enc.err.<mã>`. Hộp đóng → quên file + mật khẩu. Tách phần "từ `text` tới `preview`" của `onFileChange` thành
   hàm `showPreview(text, fileName)` dùng chung cho cả hai đường.
4. `onBackupNow`: thông báo thành công thêm đuôi `backup.enc.savedEncrypted` khi `r.encrypted`.
5. Mọi thao tác trên chạy được cả khi đã đăng nhập (nút "Sao lưu ngay" của tài khoản cũng mã hóa nếu đã bật).

### E. i18n (en + vi) — khóa mới

`backup.enc.setup`, `backup.enc.on`, `backup.enc.change`, `backup.enc.off`, `backup.enc.password`, `backup.enc.confirm`,
`backup.enc.oldPassword`, `backup.enc.forgetWarn`, `backup.enc.understand`, `backup.enc.changeNote`, `backup.enc.save`,
`backup.enc.working`, `backup.enc.enabled`, `backup.enc.changed`, `backup.enc.disabled`, `backup.enc.offConfirm`,
`backup.enc.mismatch`, `backup.enc.askTitle`, `backup.enc.askMessage`, `backup.enc.savedEncrypted`,
`backup.enc.err.wrongPassword`, `backup.enc.err.corrupt`, `backup.enc.err.unsupported`, `backup.enc.err.tooLarge`.
Lỗi mật khẩu yếu dùng lại khóa sẵn có của thư mục bảo mật.

### F. Tài liệu

`SECURITY.md` thêm mục "File sao lưu mã hóa" (thuật toán + định dạng như trên, giới hạn: kho `chrome.storage.local` vẫn chữ
thường khi máy đang chạy mã độc; quên mật khẩu = mất file). `docs/privacy-policy.html` đoạn sao lưu thêm một câu: file có thể
được mã hóa bằng mật khẩu chỉ người dùng biết, BBQOne không lưu mật khẩu đó.

## KHÔNG được đổi

`parseBackup` và mọi lớp kiểm của B1 (danh sách trắng trường, UUID, trần 50 MB / 100k dòng / độ sâu 64, lọc URL bookmark, lọc
HTML ghi chú); `BACKUP_FORMAT` (= 1); tên file sao lưu; B2 (tự sao lưu mặc định tắt, `autoOptIn`); `src/utils/textCrypto.ts`
(không sửa, không import từ đó trừ hằng số nếu cần), `src/utils/sitePassword.ts`; manifest / quyền; `package.json`.

## Test

| Ca | Kiểm |
|---|---|
| S3.1 | `backupCrypto.ts` nạp được; chỉ import `@noble/hashes/argon2.js` + `./backupFile`; không `chrome.` / `console.` / `localStorage` |
| S3.2 | `createBackupCrypto` → `{ v: 1, publicJwk (đúng 4 trường), recipient (argon2id 65536 / 3 / 1, salt 16 byte, iv 12 byte) }`; JSON của cấu hình không chứa trường `d`; hai lần tạo cùng mật khẩu → salt / khóa khác nhau; mật khẩu rỗng → `emptyPassword` |
| S3.3 | Mã hóa → giải mã ra **đúng từng byte** chuỗi gốc (có tiếng Việt + emoji); file là JSON `format: 2`, `app: 'bbqone'`, không có `counts`, không chứa tiêu đề ghi chú mẫu dưới bất kỳ dạng chữ thường nào; `epk` đúng 4 trường; hai lần mã hóa cùng dữ liệu → `epk` / `iv` / `ct` khác nhau |
| S3.4 | `encryptBackupText` **không** nhận mật khẩu và không chạy Argon2id (< 300 ms) |
| S3.5 | **Kiểm chéo độc lập:** giải file do module tạo chỉ bằng API gốc của Node (`crypto.argon2Sync`, `createDecipheriv`, `diffieHellman`, `hkdfSync`, `zlib.gunzipSync`) → ra đúng chuỗi gốc |
| S3.6 | Sai mật khẩu → `wrongPassword`; sửa 1 byte `ct` → `corrupt`; sửa 1 byte `recipient.ct` → `wrongPassword`; sửa `iv` → `corrupt`; đổi `epk` sang điểm khác → `corrupt` |
| S3.7 | Từ chối **trước khi** chạy Argon2id (< 300 ms): `alg` lạ, `zip` lạ, `kdf` lạ, `m` = 4194304, `t` = 1000, `p` = 8 → `unsupported`; salt 8 byte, iv 16 byte, `recipient.ct` 5000 byte, `epk` thiếu `y`, `epk.crv = 'P-384'` → `corrupt` |
| S3.8 | Bom nén: 200.000 ký tự `a` mã hóa hợp lệ, giải với `maxBytes: 1000` → `tooLarge`; với mặc định → ra đủ |
| S3.9 | `rewrapBackupCrypto`: `publicJwk` giữ nguyên, salt / iv / ct đổi; file mã hóa bằng cấu hình **cũ** mở bằng mật khẩu cũ (không mở bằng mật khẩu mới); file mới mở bằng mật khẩu mới; sai mật khẩu cũ → `wrongPassword` |
| S3.10 | `detectEncryptedBackup`: file format 2 → object; file format 1, JSON khác, không phải JSON → `null` |
| S3.11 | `parseBackup` không đổi: file format 2 → `newer_format`; file format 1 vẫn `ok`; `BACKUP_FORMAT === 1` |
| S3.12 | Service thật (mock `chrome.storage` + `chrome.downloads` + `Blob`): chưa bật → `backupNow` ghi file format 1 như cũ, `encrypted: false`; đã bật → file format 2 không chứa chữ thường, `encrypted: true`, giải ra đúng dữ liệu; `maybeAutoBackup` đã bật → file format 2 mà **không** hỏi mật khẩu; `applyRestore` ghi bản `before-restore` format 2; `writeBackupCrypto(null)` → lại format 1; khóa `bbqone_backup_crypto` hỏng → coi như chưa bật |
| S3.13 | Giao diện (đọc mã): ô mật khẩu `type="password"` + `autocomplete` đúng; `secureFolderPasswordIssue`; ô tick bắt buộc; `onBeforeUnmount` xóa ô; đường khôi phục gọi `detectEncryptedBackup` → `decryptBackupFile` → `parseBackup(…, sanitizeNoteHtml)`; `backup.warnPlain` chỉ hiện khi chưa bật |
| S3.14 | i18n: đủ 24 khóa `backup.enc.*` ở en + vi, không khóa nào trống |

## Nghiệm thu

Test GREEN · mọi harness PASS (B1, B2, SEC1 vẫn xanh) · `vue-tsc` sạch · build OK · `npm audit` 0 · `dist/manifest.json`
quyền y như trước.

## FLAG liên đới

- Writer kiểm trên Chromium: bật mã hóa → "Sao lưu ngay" → file tải về là format 2, không có chữ thường; khôi phục file đó
  (đúng / sai mật khẩu); file format 1 cũ vẫn khôi phục; tự sao lưu khi mở không hỏi gì; đổi mật khẩu; tắt.
- PoC red team: file mã hóa độc (tham số KDF khổng lồ, bom nén, `epk` lạ, bản rõ bên trong chứa `<img onerror>` /
  `javascript:`) → bị từ chối hoặc đi qua đủ bộ lọc B1.
- Thông báo cho người dùng cũ: file tạo trước khi bật vẫn là chữ thường — nên xóa tay (ghi trong hướng dẫn phát hành).
