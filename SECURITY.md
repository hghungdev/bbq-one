# BBQOne — Security (Sprint 4)

## Secrets & environment

- **Không** hardcode `VITE_SUPABASE_URL` hoặc `VITE_SUPABASE_ANON_KEY` trong source; chỉ đọc qua `import.meta.env` (xem `src/services/supabase.ts`).
- Copy `.env.example` → `.env` và điền giá trị thật. File `.env` đã được liệt kê trong `.gitignore` (kèm `.env.*`, trừ `.env.example`).
- **Anon key** vẫn là “public client key” theo thiết kế Supabase; bảo vệ dữ liệu chủ yếu nhờ **RLS** và không commit secret khác (service role, v.v.).

## Content Security Policy (MV3)

CSP cho `extension_pages` nằm trong `public/manifest.json`:

- `script-src 'self' 'wasm-unsafe-eval'` — cho phép bundle extension + WebAssembly (Shiki highlight).
- `style-src` — `'self'`, `'unsafe-inline'` (HTML từ Shiki, style scoped của Vue).
- `font-src` — `'self'`, `data:` — font Inter đóng gói kèm (`src/assets/fonts/inter/`, P1), không gọi máy chủ font ngoài.
- `connect-src` — `'self'` + Supabase HTTPS. Nguồn `public/manifest.json` ghi `https://*.supabase.co`; lúc build,
  `build/pinSupabaseCsp.ts` (gọi trong `vite.config.ts`) ghim thành đúng host project lấy từ `VITE_SUPABASE_URL` (SEC-22) → CSP
  chặn trang extension và service worker gửi dữ liệu tới project Supabase khác. URL trống hoặc không phải host `supabase.co` hợp
  lệ (vd mẫu trong `.env.example`) thì build **giữ wildcard** và in cảnh báo `[bbqone] CSP connect-src GIỮ …`. `host_permissions`
  không đổi. Sang project Supabase khác = phải build và phát hành lại. Gói phát hành build bằng `npm run build:store`: chưa ghim
  được thì lệnh dừng với lỗi thay vì chỉ cảnh báo.
- 2.1.1 (SEC-5) siết thêm: `default-src 'self'`, `img-src 'self' data:`, `object-src 'none'`, `frame-src 'none'`,
  `base-uri 'none'`, `form-action 'none'` — ảnh / iframe / form / `<base>` từ ngoài bị chặn.

Sau khi đổi CSP, load lại extension từ `dist/` và smoke test login, search, editor (Shiki); chạy PoC hồi quy bảo mật
(lệnh trong `specs/REDTEAM-PROFILE.md`). Kế hoạch bảo mật còn lại: `specs/ROADMAP-SEC.md`.

## Phụ thuộc + công cụ build (T4, 2.4.0)

- CI (`.github/workflows/ci.yml`) chặn khi `npm audit --audit-level=high` có lỗi. 2.4.0 vá công cụ build: vite 6.4.6 và
  `node-html-parser` 9 qua `overrides` trong `package.json` (`@crxjs/vite-plugin` vẫn khai bản 7). Còn 3 lỗi mức vừa cùng một
  gốc (`minimatch` ← `@vue/language-core` ← `vue-tsc` 2), chờ nâng `vue-tsc` 3 ở 2.5.0. Tất cả là công cụ build, không nằm
  trong gói gửi người dùng (`npm audit --omit=dev` = 0).
- **Thư viện mật mã (SEC-21):** `@noble/hashes` ghim đúng `2.5.1` (không `^`) — nâng phiên bản là một thay đổi có chủ đích.
  `specs/SEC20-hardening-2.4.0.test.mjs` so Argon2id của thư viện với Argon2id gốc của Node bằng đầu vào ngẫu nhiên ở mỗi lần
  chạy CI.
- **Dependabot `cooldown`:** PR nâng phiên bản chỉ mở khi bản phát hành đã đủ 7 ngày (npm bản lớn: 30 ngày); cập nhật bảo mật
  không bị trễ.

## Phạm vi mã hóa đầu-cuối (Encrypted account)

| Dữ liệu | Mã hóa phía client | Ghi chú |
|---|---|---|
| Ghi chú (tiêu đề + nội dung, ngoài secure folder) | ✅ S2C | secure folder có mật khẩu riêng (S1). **Mục bật trong Settings đang tạm ẩn (S3b)** — tài khoản đã bật vẫn mở khóa bình thường |
| Tên thư mục, bản sao lưu bookmark | ⏳ S3 | Bookmark PIN cũ đã gỡ (S3a) |
| **Lịch** (tiêu đề, mô tả) | ❌ **có chủ đích** | cần dạng đọc được cho link Google Calendar (G1) — quyết định 2026-10-28, xem `specs/ROADMAP-S.md`; chỉ chủ tài khoản đọc qua RLS |

## Row Level Security (Supabase)

1. Bật RLS và policy “owner” cho `folders` và `notes` (xem `supabase/002_rls_policies.sql`).
2. Cột FTS tùy chọn: `supabase/001_notes_fts_column.sql`.

### Kiểm tra RLS (không có JWT người dùng)

Kỳ vọng: **không đọc được** dữ liệu của user (thường là **0 dòng** với `anon` + không gửi `Authorization: Bearer <access_token>`), không phải lỗi 500.

**Cách 1 — REST (curl)**  
Thay `PROJECT_REF`, `ANON_KEY`. Chỉ gửi `apikey`, **không** gửi `Authorization: Bearer <access_token>` của user:

```bash
curl -sS "https://PROJECT_REF.supabase.co/rest/v1/notes?select=id" \
  -H "apikey: ANON_KEY" \
  -H "Prefer: return=representation"
```

Với policy `auth.uid() = user_id`, khi không có JWT session user thì `auth.uid()` là **null** → kết quả hợp lệ là **mảng rỗng** `[]` (không được thấy note của ai). Nếu vẫn thấy dòng dữ liệu, kiểm tra lại RLS/policy hoặc đang dùng service role.

**Cách 2 — SQL Editor (role postgres / service)**  
Chạy với quyền admin để xác nhận policy tồn tại; đừng dùng service role trong extension.

**Cách 3 — Trong app**  
Đăng xuất / xóa session trong `chrome.storage` rồi gọi API: không được thấy notes của user khác.

Nếu **có** dữ liệu khi không đăng nhập, kiểm tra lại policy và không dùng `service_role` trong extension.

## Sprint “Sync + Polish” — audit nhanh

- **Quyền extension**: khớp `public/manifest.json` — `storage` + `unlimitedStorage` (cache local-first), `alarms` (đồng bộ nền), `bookmarks` / `downloads` (backup & export), `clipboardWrite`, `offscreen`, `contextMenus`. Không dùng `identity` / content scripts.
- **Background**: service worker chỉ gọi `syncService.syncFromCache()` (đọc `notes_cache`, push bản ghi “dirty”, rồi cố gắng `getAll()` để refresh cache khi online). Không log session ra console trong production.
- **Dữ liệu**: anon key + RLS như trên; `synced_at` chỉ cập nhật sau khi push thành công.

### QA thủ công — offline → online

1. Mở popup, đảm bảo đã đăng nhập và có ít nhất một note.
2. Tắt mạng (DevTools → Network → Offline hoặc tắt Wi‑Fi), sửa note và lưu (Ctrl+S) — trạng thái footer: **UNSAVED** khi đang gõ, sau lưu cache local vẫn nhất quán.
3. Bật lại mạng, bấm **[ SYNC ]** — kỳ vọng **SYNCING...** rồi **SYNCED**, note khớp trên Supabase (hoặc tab khác sau refresh).
4. (Tuỳ chọn) Đợi alarm ~24h hoặc tạm đổi `periodInMinutes` trong dev để kiểm tra SW — kỳ vọng không crash và cache cập nhật khi online.

## Secure folder — invariant lưu trữ (S1)

- `chrome.storage.local` **không bao giờ** chứa plaintext của note thuộc secure folder.
  State in-memory giữ plaintext để hiển thị sau khi unlock; `persistCache()` niêm phong lại
  (`sealSecureRowsForCache`) trước mỗi lần ghi đĩa.
- CryptoKey chỉ sống trong RAM (Pinia) và chết khi popup đóng — cache trên đĩa phải ở dạng
  envelope để invariant đó có ý nghĩa.
- Đường push lên cloud đã được guard riêng tại `sync.service.ts:114-123` (không push plaintext
  khi thiếu key). Hai lớp này độc lập, đừng gộp.
- Plaintext tồn dư từ bản ≤ 1.3.3 (ghi trước khi có invariant) bị ghi đè ở lần `persistCache()`
  thành công đầu tiên sau khi cập nhật — mở app online một lần là đủ. Giới hạn nền tảng:
  `chrome.storage.local` chạy trên LevelDB — giá trị đã bị đè có thể còn nằm trong file `.ldb`
  cũ tới khi compaction; extension API không có cách xóa forensic.

## Secure folder — khóa, salt, số vòng (S9, 2.2.0)

- Khóa dẫn thẳng từ mật khẩu + `secure_salt` (PBKDF2-HMAC-SHA256 → AES-GCM 256). Thư mục mới / đổi mật khẩu:
  **600.000 vòng** (`DEFAULT_PBKDF2_ITERATIONS`); thư mục cũ mở bằng `pbkdf2_iterations` của chính nó, nâng cấp do người
  dùng bấm (giữ mật khẩu).
- **Chốt salt:** khóa trong RAM nhớ salt đã dẫn ra nó; thư mục mang salt khác (đổi mật khẩu ở máy / tab khác) → `getKey`
  trả null ngay (mọi đường ghi từ chối), khóa bị quên, hộp mở khóa báo lý do. Nghe `chrome.storage.onChanged` để ngữ cảnh
  khác (tab / popup / SW) cũng nhận ra. Rủi ro còn lại: máy chưa đồng bộ về salt mới mà **tạo** ghi chú mới → ghi chú đó
  mã hóa bằng khóa cũ (sửa ghi chú cũ bị khóa lạc quan C9 chặn). Muốn đóng hẳn cần máy chủ so salt khi ghi.
- Mật khẩu mới ≥ 10 ký tự, chặn mật khẩu phổ biến (`utils/passwordStrength.ts`).
- **Đổi khóa nguyên tử (SEC-13, 2.3.1):** Bật bảo mật / Nâng cấp / Đổi mật khẩu tính sẵn mọi bản mã rồi ghi **một lần** —
  đã đăng nhập: RPC `bbq_rekey_secure_folder` (`supabase/migrations/020_secure_folder_rekey.sql`, một giao dịch, SECURITY
  INVOKER, khóa dòng thư mục, từ chối salt lệch / thiếu ghi chú); chưa đăng nhập: một `chrome.storage.local.set`. Lỗi →
  không gì đổi (trước đây mất mạng giữa chừng = ghi chú mất vĩnh viễn).

## Xác thực 2 bước (S2, 2.3.0)

- TOTP, **tùy chọn** (người dùng bật trong Cài đặt). Phiên `aal1` của tài khoản đã có factor xác minh = **chưa đăng
  nhập**: `authMode.isAuthenticated()` trả false (không đồng bộ / không ghi cloud, kể cả service worker), cờ
  `bbq_auth_logged_in` chỉ bật sau bước 2.
- **Chặn ở máy chủ:** `supabase/migrations/019_mfa_enforce.sql` — policy RESTRICTIVE `mfa_aal2_if_enrolled` trên mọi bảng
  public có `user_id`: có factor verified thì JWT phải `aal2`.
- **Thứ tự:** dashboard bật TOTP → mọi máy lên 2.3.0 → chạy migration 019 → mới bật 2FA. Bản < 2.3.0 với tài khoản đã bật
  2FA: RLS trả 0 dòng (dữ liệu không mất, máy cũ thấy trống).
- Đổi mật khẩu (đăng nhập lại để kiểm) và tắt 2FA đều hỏi mã. Mất điện thoại: thêm lại bằng chuỗi bí mật đã lưu, hoặc admin
  xóa factor (dashboard › Authentication › Users › MFA). Chưa có mã khôi phục (`recovery_code`) — để sau.
- **Đổi mật khẩu trên phiên tạm (SEC15, 2.5.0):** kiểm mật khẩu hiện tại, nhập mã 2FA và đổi mật khẩu đều chạy trên một client
  Supabase tạm (chỉ trong RAM); máy chủ đổi xong mới đưa phiên mới vào client chính. Sai mật khẩu hiện tại hoặc sai mã không ảnh
  hưởng phiên đang dùng. Đổi xong máy chủ thu hồi mọi phiên khác — máy khác bị đăng xuất khi access token đang giữ hết hạn.
  Mạng rớt đúng lúc nhận phiên mới: mật khẩu đã đổi, phải đăng nhập lại. Nếu project Supabase bật "Single session per user"
  (BBQOne không bật) thì lần đăng nhập tạm tự đá phiên đang dùng, kể cả khi sau đó sai mã.

## Công cụ mã hóa văn bản (A1, 2.4.0)

`src/utils/textCrypto.ts` — mã hóa / giải mã chữ bằng mật khẩu, chạy trong trang extension.

- **Định dạng ghi ra:** `bbqaes:1:` + base64url không đệm của `salt(16) ‖ iv(12) ‖ ciphertext ‖ tag(16)`. Salt và IV lấy mới
  bằng `crypto.getRandomValues` ở mỗi lần mã hóa.
- **Khóa:** Argon2id 64 MiB · 3 lượt · 1 luồng (`@noble/hashes`, JS thuần, đóng gói sẵn), mật khẩu chuẩn hóa NFC, ra khóa
  32 byte. **Mã hóa:** AES-256-GCM (WebCrypto), AAD `bbqaes:1`. Đổi thuật toán / tham số = tiền tố mới (`bbqaes:2:`), không
  sửa hằng số của phiên bản 1.
- **Định dạng tương thích — chỉ đọc:** Base64 chuẩn (có hoặc không có dấu `=` đệm) không tiền tố của `salt(16) ‖ iv(12) ‖ ciphertext ‖ tag(16)`, khóa
  PBKDF2-SHA256 150.000 vòng, không AAD. BBQOne không bao giờ ghi ra định dạng này.
- **Không lưu, không log, không mạng:** chữ, mật khẩu và kết quả chỉ nằm trong bộ nhớ của component; rời mục hoặc đóng popup
  là bỏ. Ô nhập đặt `spellcheck="false"` + `autocomplete="off"`.
- **Giới hạn:** mật khẩu yếu vẫn đoán được (Argon2id chỉ làm mỗi lần đoán đắt hơn; công cụ cảnh báo, không chặn); không chống
  máy đã nhiễm mã độc; chuỗi mã hóa không giấu độ dài văn bản; nội dung đã bấm Sao chép nằm trong clipboard của hệ điều
  hành (mật khẩu và văn bản đã giải mã thì tự xóa sau 60 giây — giới hạn ở mục Mật khẩu ngẫu nhiên; chuỗi đã mã hóa thì
  không); quên mật khẩu là không giải được.

## File sao lưu mã hóa (S3, 2.5.0)

`src/utils/backupCrypto.ts` — **tùy chọn, mặc định tắt** (Cài đặt › Sao lưu). Mã hóa khóa công khai nên tự sao lưu không cần hỏi
mật khẩu.

- **Bật:** sinh cặp khóa ECDH P-256; khóa công khai lưu thường, khóa bí mật (PKCS#8) mã hóa AES-256-GCM (AAD
  `bbqone-backup-key:1`) bằng khóa Argon2id 64 MiB · 3 lượt · 1 luồng từ mật khẩu chuẩn hóa NFC, salt 16 byte. Cả hai nằm ở
  `chrome.storage.local` › `bbqone_backup_crypto`; mật khẩu và khóa bí mật dạng thô không bao giờ được lưu hay ghi log.
- **Mỗi file (`format: 2`; sao lưu tay, tự động, bản an toàn trước khi khôi phục):** cặp khóa tạm mới → ECDH → HKDF-SHA256 (salt
  rỗng, info `bbqone-backup:2`) → AES-256-GCM, IV 12 byte ngẫu nhiên, AAD `bbqone-backup:2`. Bản rõ = nguyên file `format: 1`,
  nén gzip. File mang theo khóa bí mật đã bọc (`enc.recipient`) → khôi phục ở máy khác chỉ cần file + mật khẩu.
- **Khôi phục — file là dữ liệu ngoài:** thuật toán, tham số Argon2id (phải đúng bằng của BBQOne) và độ dài từng trường được kiểm
  **trước** khi chạy Argon2id; giải nén có trần 50 MB; chuỗi giải ra đi qua `parseBackup` + lọc HTML y như file chữ thường.
- **Giới hạn:** chỉ bảo vệ **file**: dữ liệu trong `chrome.storage.local` vẫn là chữ thường (trừ phần đã mã hóa riêng) nên không
  chống mã độc đang chạy trên máy. Quên mật khẩu = mất file. Mật khẩu yếu vẫn đoán được từ chính file. Lớp ngoài lộ ngày giờ,
  phiên bản và kích thước. File không được ký: ai có file cũng có khóa công khai nên tạo được file khác mở bằng cùng mật khẩu —
  mã hóa không chứng minh file do bạn tạo. Đổi mật khẩu thay cả cặp khóa: mật khẩu cũ chỉ còn mở được
  file cũ, không giải được file tạo sau khi đổi. File tạo trước khi bật vẫn là chữ thường — tự xóa.
- **Cấu hình hỏng (Y2):** `bbqone_backup_crypto` có trong kho nhưng sai dạng → dừng mọi lần ghi file (kể cả tự động và bản an
  toàn trước khi khôi phục) và báo trong Cài đặt, không lùi về chữ thường.

## Mật khẩu ngẫu nhiên (A4, 2.4.0)

`src/utils/randomPassword.ts` — chế độ mặc định của mục Mật khẩu & mã hóa.

- **Nguồn ngẫu nhiên:** `crypto.getRandomValues` (32 bit mỗi lần) + **lấy mẫu loại bỏ**: vứt giá trị ≥ bội lớn nhất của `n` dưới
  2³² rồi mới `% n`, nên không lệch về ký tự nào. Không dùng `Math.random`.
- **Cách tạo:** mỗi bộ đang bật góp ≥ 1 ký tự, phần còn lại lấy từ mọi bộ gộp lại (bật "không lặp ký tự" → lấy không hoàn
  lại), rồi xáo toàn bộ bằng Fisher–Yates. Mặc định 16 ký tự, 4 bộ, bỏ ký tự dễ nhầm `iI1loO0` (66 ký tự); độ dài 8–64.
- **Số bit hiện trên màn hình là ước lượng:** `độ dài × log2(số ký tự)` làm tròn xuống (mặc định 96), không trừ phần mất đi do
  bắt buộc đủ mỗi bộ — đáng kể nhất khi mật khẩu ngắn.
- **Không lưu, không gửi, không log:** mật khẩu chỉ nằm trong bộ nhớ của component; rời chế độ hoặc đóng popup là bỏ. Thiết lập
  cũng không được nhớ.
- **Ẩn mặc định (SEC-23):** ô mật khẩu che chữ cho tới khi bấm icon con mắt; Sao chép chạy được khi đang ẩn.
- **Clipboard tự xóa sau 60 giây (SEC-23):** áp dụng khi chép mật khẩu ngẫu nhiên, mật khẩu tạo từ mật khẩu gốc, mật khẩu mã
  hóa và văn bản đã giải mã — bằng nút Sao chép hoặc tự chép (Ctrl+C, Ctrl+X, menu chuột phải, kể cả một phần — P20). Trang chỉ gửi tín hiệu cho service worker (không kèm nội dung), alarm `bbqone-clipboard-clear` hết
  giờ thì ghi đè clipboard bằng một dấu cách; chép bí mật lần nữa thì tính lại từ đầu; sau đó dùng BBQOne
  chép thứ không bí mật (ghi chú, chuỗi đã mã hóa…) thì hủy lần hẹn, để không xóa oan thứ vừa chép.
  Chuỗi bí mật 2FA (Cài đặt › Xác thực 2 bước) và recovery key cũng tự xóa theo cơ chế này (SEC20c).
  Lần xóa này **"mù"**: BBQOne không có quyền đọc clipboard nên ghi đè **dù lúc đó clipboard đang chứa gì**, kể cả thứ người dùng
  vừa chép từ chương trình khác. Lịch sử clipboard của hệ điều hành (Windows Clipboard History, Win+V) **không** bị xóa. Chrome
  đã đóng thì không xóa được đúng hạn.
- **Giới hạn:** không tạo lại được — người dùng phải tự lưu; trong lúc chưa bị xóa, chương trình khác đọc được mật khẩu trong
  clipboard; không chống máy đã nhiễm mã độc.

## Mật khẩu từ mật khẩu gốc (A2 / A5, 2.4.0)

`src/utils/sitePassword.ts` — hàm tất định: mật khẩu gốc + thiết lập → luôn cùng một mật khẩu. Tên trang và tài khoản **không
bắt buộc** (tùy chọn nâng cao): để trống = `''` trong `context`. Không có tên trang → **một mật khẩu cho mọi nơi**.

### Đặc tả thuật toán phiên bản 1

**ĐÓNG BĂNG — đổi là mật khẩu người dùng đổi theo** (họ mất quyền vào tài khoản đã đăng ký). Cần đổi thì thêm phiên bản 2
chạy song song. `specs/A2-site-password.test.mjs` chốt bằng 5 vector cố định,
`specs/A5-master-only.test.mjs` thêm vector cho tên trang rỗng: mật khẩu gốc `correct horse battery staple`, còn lại mặc định →
`f?%k!mqPrDxKZ3h*sutd`.

1. **Chuẩn hóa**
   - Mật khẩu gốc: NFC; không cắt khoảng trắng, không đổi hoa / thường.
   - Tên trang: NFC → `trim` → chữ thường → bỏ tiền tố giao thức `^[a-z][a-z0-9+.-]*://` → cắt từ ký tự `/`, `?` hoặc `#` đầu
     tiên → bỏ **một** `www.` ở đầu → bỏ các dấu `.` ở cuối → gộp mỗi dãy khoảng trắng thành một dấu cách → `trim`.
     (`https://www.Facebook.com/login?x=1` → `facebook.com`; `m.facebook.com` giữ nguyên.)
     Không bắt buộc; để trống hoặc chỉ có khoảng trắng = `''`.
   - Tài khoản (không bắt buộc): NFC → `trim` → chữ thường; bỏ trống = `''`.
2. **Ngữ cảnh:** `flags` = ghép `l` / `u` / `d` / `s` của các bộ ký tự đang bật, đúng thứ tự đó.
   `context = JSON.stringify(['bbqone-site-password', 1, site, account, counter, length, flags])`.
3. **Salt:** `SHA-256(UTF-8(context))` — 32 byte.
4. **Entropy:** Argon2id(UTF-8(mật khẩu gốc), salt), 64 MiB · 3 lượt · 1 luồng, ra 64 byte.
5. **Ánh xạ:** coi 64 byte là một số nguyên không dấu big-endian `E` (BigInt); `take(n)` trả `E mod n` rồi gán
   `E = E div n`.
   - Bộ ký tự, theo thứ tự: `a–z` · `A–Z` · `0–9` · ký hiệu `!@#$%&*?-_=+`. `sets` = các bộ đang bật; `alphabet` = nối chúng
     lại theo thứ tự đó.
   - Lấy `length − sets.length` ký tự, mỗi ký tự `alphabet[take(alphabet.length)]`, nối theo thứ tự lấy.
   - Lấy **đủ** các ký tự bắt buộc trước — mỗi bộ trong `sets` một ký tự `set[take(set.length)]` — rồi mới chèn lần lượt từng
     ký tự đó vào vị trí `take(độ dài hiện tại + 1)` (0 = đầu chuỗi).

Mặc định: 20 ký tự, bật cả 4 bộ, lần đổi (`counter`) 1. Giới hạn: độ dài 8–64, lần đổi 1–9999.

### Mô hình đe dọa

- **Không nhập tên trang:** mọi nơi dùng chung một mật khẩu — lộ ở một trang là kẻ tấn công thử được ngay ở trang khác. Giao
  diện cảnh báo điều này ngay từ trước khi tạo (SEC-20), kèm nút thêm tên trang; muốn tách từng trang thì nhập tên trang hoặc
  dùng mật khẩu ngẫu nhiên.
- **Lộ mật khẩu của một trang:** có nhập tên trang thì không suy thẳng ra mật khẩu trang khác, nhưng trong mọi trường hợp kẻ
  tấn công biết thuật toán đều có thể đoán offline mật khẩu gốc — mỗi lần đoán tốn 64 MiB bộ nhớ và 3 lượt Argon2id. Mật khẩu gốc yếu thì **mọi** trang đều yếu; đoán ra mật
  khẩu gốc là tính được mật khẩu của mọi trang.
- **Không lưu gì:** mật khẩu gốc, mật khẩu tạo ra và cả thiết lập từng trang (tên trang, tài khoản, độ dài, bộ ký tự, lần đổi)
  đều không ghi xuống máy, không gửi lên máy chủ. Người dùng phải tự nhớ và nhập lại đúng; quên mật khẩu gốc là không tạo
  lại được.
- **Không chống** máy đã nhiễm mã độc (đọc bàn phím / màn hình / clipboard) hay trang giả mạo mà người dùng tự dán mật khẩu
  vào.


## Encrypted account (S2C1)

- Bật (opt-in) qua ceremony: passphrase (≥10, PBKDF2-SHA256 600k) + recovery key 160-bit hiện
  MỘT lần; commit = một upsert `user_crypto` duy nhất (atomic).
- DEK / `K_content` không bao giờ xuống đĩa. Ghi chú ngoài secure folder được encrypt v2 trước
  khi lên server và trước khi xuống `chrome.storage.local` (qua seal S1).
- **Khóa theo phiên trình duyệt (S2C1.3):** sau khi mở khóa, DEK nằm trong
  `chrome.storage.session` (RAM của trình duyệt — không ghi đĩa, không lộ cho content script)
  để popup mở lại không phải gõ passphrase và service worker mã hóa được khi đồng bộ. Tự khóa
  sau **30 phút không thao tác**, khi đóng trình duyệt, khi reload/update extension, khi logout,
  hoặc khi bấm **Khóa ngay** (Settings). Cùng chỗ với refresh token Supabase.
- **Mở khóa offline (S2C1.3):** row `user_crypto` (salt, DEK đã bọc, verifier — bản giống hệt nằm
  trên server) được cache trong `chrome.storage.session`, không cache xuống `chrome.storage.local`
  → mất mạng vẫn mở khóa được, còn người đọc được ổ đĩa không có gì để dò passphrase.
- Conflict backup (`bbqone_conflict_backups`) lưu bản đã mã hóa (S2C1.2).
- **Chưa biết trạng thái (S2C1.5 → S2C1.6):** đã đăng nhập mà chưa biết account có bật mã hóa
  không → thay đổi được **giữ lại trên máy**, không gửi server (mọi đường push fail-closed); draft
  chưa được áp. Biết trạng thái rồi mới đẩy (có key → mã hóa). Giới hạn: nếu account **đã bật** mà
  lần kiểm tra lỗi, sửa trong lúc đó nằm trên đĩa dạng rõ tới lần mở khóa kế tiếp — đổi lại user
  không bật mã hóa không bao giờ mất quyền sửa khi Supabase trục trặc. "Đã đăng nhập" ở đây tính
  cả lúc `auth.init()` còn treo (S2C1.7): router dùng cờ đăng nhập đã cache như khi offline, để
  store không coi là "chưa đăng nhập" trong khi service đã có session.
- **Khóa (S2C1.5/1.6):** mọi đường khóa (Khóa ngay, tự khóa, logout, mất session) seal đĩa rồi nạp
  lại RAM trong một lượt độc quyền với việc ghi cache; thao tác đang chờ mạng lúc khóa chỉ được để
  lại bản mã hóa. Chỉ bật mã hóa được khi server xác nhận account chưa bật (insert-only — không bao
  giờ đè `wrapped_dek` đã có).
- Quên passphrase: recovery key mở DEK và BẮT BUỘC đặt passphrase mới (re-wrap, 1 UPDATE);
  recovery key cũ vẫn hiệu lực cho tới khi regenerate (S2C2).
- Trạng thái chuyển tiếp (tới khi backfill S2C2 xong): ghi chú cũ chưa từng sửa lại vẫn là
  plaintext trên server — không tệ hơn hiện trạng, thu hẹp dần. Row đã mã hóa không bao giờ
  hiển thị dạng `bbq:2:…` trần (mask ở NoteItem).
