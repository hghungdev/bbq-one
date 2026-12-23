# Rà soát red team — BBQOne 2.5.0 trước khi lên Store (2026-12-23)

> **Phạm vi:** thay đổi `19463d3..` của nhánh `feat/2.5.0` (2.4.0 → 2.5.0): file sao lưu mã hóa (`utils/backupCrypto.ts`,
> `services/backupFile.service.ts`, `components/backup/*`), đổi mật khẩu tài khoản trên client tạm (`services/auth.service.ts`,
> `services/supabase.ts`, `stores/auth.ts`), ô tick khi bật 2FA, các sửa nhỏ Y1, và các bản nâng thư viện (`vue-tsc` 3,
> Tiptap 3.35.2, `vue-router` 4.6.5, action CI ghim SHA). Rà soát đi cùng audit từng mục của Writer (harness trong bản sao LF,
> Playwright trên Chromium thật với `dist/` thật, kiểm chéo mật mã bằng API gốc của Node). Đánh số tiếp từ SEC-25.

## Kết luận ngắn

**Không còn ca Nghiêm trọng / Cao / Vừa đang mở.** Ba ca tìm ra trong lúc audit đã được vá ngay trong 2.5.0 (SEC-25, 26, 27);
một lỗi có sẵn từ 2.3.2 được vá kèm (SEC-31). Còn lại là giới hạn thiết kế đã ghi trong tài liệu. Bề mặt tấn công từ trang web
**không đổi** so với 2.4.0: quyền, `host_permissions`, CSP, `commands` y nguyên; không content script.

| # | Mức | Một câu | Trạng thái |
|---|---|---|---|
| SEC-25 | **Vừa** | Đổi mật khẩu sao lưu chỉ bọc lại khóa bí mật, **giữ nguyên cặp khóa** → ai có mật khẩu cũ + một file cũ giải được mọi file mới | ✅ vá ở `Y2` — đổi mật khẩu thay cả cặp khóa |
| SEC-26 | Thấp | Cấu hình mã hóa trong kho bị hỏng → lặng lẽ ghi file **chữ thường** (kể cả tự sao lưu) | ✅ vá ở `Y2` — trạng thái `broken`: dừng sao lưu, báo, không khôi phục khi không tạo được bản an toàn |
| SEC-27 | Thấp | Đổi mật khẩu tài khoản: mất phản hồi `updateUser` (đã đổi ở máy chủ) → mã đăng xuất **phiên duy nhất còn sống**, báo như chưa đổi | ✅ vá ở `SEC15b`, `Y2`, `Y3` — giữ phiên tạm, nhận vào client chính, báo "không chắc" |
| SEC-28 | Thông tin | File mã hóa mang theo khóa bí mật đã bọc → ai có một file đều thử mật khẩu ngoại tuyến được | Chấp nhận — Argon2id 64 MiB · 3 lượt, mật khẩu ≥ 10 ký tự + chặn mật khẩu phổ biến; ghi trong SECURITY.md |
| SEC-29 | Thông tin | Bật mã hóa không đụng tới file đã tải trước đó; xuất bookmark HTML và kho `chrome.storage.local` vẫn chữ thường | Chấp nhận — thông báo khi bật nhắc xóa file cũ; hướng dẫn phát hành nhắc lại |
| SEC-30 | Thông tin | Đổi mật khẩu thu hồi phiên khác ở máy chủ nhưng access token (JWT) cũ còn dùng được tới khi hết hạn (≤ 1 giờ) | Chấp nhận — giới hạn của Supabase; ghi trong SECURITY.md |
| SEC-31 | Thấp (có từ 2.3.2) | Khôi phục từ file xong, công tắc "Tự động sao lưu" lặng lẽ tắt (`applyRestore` ghi `autoEnabled` thay `autoOptIn`) | ✅ vá ở `Y3`. Bản 2.3.2 / 2.4.0 đang phát hành còn lỗi — không chặn, không cần bản vá riêng |

## Phát hiện (chi tiết)

### SEC-25 (Vừa, đã vá) — đổi mật khẩu sao lưu không vô hiệu mật khẩu cũ

- **Bằng chứng (trước khi vá, `45ea254`):** `rewrapBackupCrypto` giải khóa bí mật bằng mật khẩu cũ rồi bọc lại bằng mật khẩu mới,
  `publicJwk` giữ nguyên. Kịch bản Chromium: sau khi đổi, `bbqone_backup_crypto.publicJwk.x` không đổi.
- **Kịch bản:** người dùng nghi lộ mật khẩu sao lưu → đổi. Kẻ đã có mật khẩu cũ + một file cũ (file nào cũng mang `recipient` =
  khóa bí mật bọc bằng mật khẩu lúc đó) giải ra khóa bí mật → giải được **mọi file tạo sau khi đổi**.
- **Vá (`Y2`):** kiểm mật khẩu cũ rồi sinh cặp khóa mới. Harness `Y2.1` ghép `recipient` cũ vào file mới + mật khẩu cũ →
  `corrupt`. Chromium: `publicJwk.x` đổi; file mới không mở bằng mật khẩu cũ; file cũ vẫn mở bằng mật khẩu cũ.

### SEC-26 (Thấp, đã vá) — hỏng cấu hình = hết mã hóa mà không báo

- **Bằng chứng:** `readBackupCrypto()` trả `null` cho cả "chưa bật" lẫn "sai dạng" → `fileText` ghi chữ thường. Chromium: đặt
  `bbqone_backup_crypto = { v: 1, publicJwk: 'hỏng' }` → "Back up now" tải file `format: 1`.
- **Vá (`Y2`):** `readBackupCryptoState()` ba trạng thái; `broken` → `BackupCryptoBrokenError`, không tải file, giao diện hiện
  cảnh báo + hai lối sửa. `applyRestore` dừng **trước khi** đụng kho nếu không tạo được bản an toàn.

### SEC-27 (Thấp, đã vá) — đổi mật khẩu tài khoản: các ca mất mạng

- **Bằng chứng:** E2E với GoTrue giả, cắt mạng đúng lúc `PUT /user` sau khi máy chủ đã đổi (bản `5918a65`): mã gọi
  `POST /logout?scope=local` cho phiên tạm — phiên duy nhất còn sống — và báo "Failed to fetch"; tải lại trang là bị đăng xuất.
- **Vá:** `SEC15b` (giữ phiên tạm, nhận vào client chính, báo "không chắc"; `setSession` thử 3 lần), `Y2` (`setSession` ném lỗi
  cũng thử lại; không đăng xuất phiên tạm sau khi đã đổi), `Y3` (`updateUser` ném lỗi). E2E: 11 / 11 + 8 / 8.

### SEC-28 … SEC-30 (Thông tin) — giới hạn thiết kế

Như bảng. SEC-28: tốc độ đoán đo ở lần rà trước ≈ 2 lần / giây / lõi với Argon2id gốc. File **không được ký**: người có một file
của nạn nhân tạo được file khác mở bằng cùng mật khẩu — nội dung vẫn đi qua `parseBackup` + lọc HTML + lọc URL bookmark (PoC).

## PoC đã chạy (đều trên `dist/` thật, Chromium)

| PoC | Kết quả |
|---|---|
| File mã hóa có tham số Argon2 khổng lồ (4 GiB · 50 lượt) | từ chối sau 8 ms, báo "không hỗ trợ" — không chạy Argon2id |
| Bom nén: file 80 KB bung ra 60 MB | "too large" sau ~0,9 s, trang không chết (giải nén từng khúc 16 KB, đếm byte) |
| Sửa 1 ký tự bản mã / `iv` / `epk` | "damaged or was modified", không xem trước |
| File mã hóa hợp lệ chứa `<img onerror>`, `<a href="javascript:">`, `<script>`, `<iframe>` bên trong | khôi phục xong kho chỉ còn `<p>hi</p><p>x</p>` — bộ lọc B1 vẫn áp sau khi giải mã |
| Kiểm chéo: Node gốc (`argon2Sync` + AES-GCM + ECDH + HKDF + gunzip) giải file do extension tạo | ra đúng dữ liệu — định dạng đúng như đặc tả, không phụ thuộc thư viện JS |
| Mật khẩu sao lưu có nằm trong `chrome.storage` (local + session) không | không, ở mọi bước (bật, đổi, khôi phục, tắt); ô mật khẩu rời DOM sau khi xong |
| Sai mật khẩu hiện tại / sai mã 2FA khi đổi mật khẩu tài khoản | phiên chính không đổi một byte, không `PUT /user`, phiên tạm bị thu hồi |
| CSP bản `build:store` (host ghim) | project Supabase khác + host lạ bị chặn ở trang **và** service worker |
| PoC hồi quy của hồ sơ (`specs/redteam/`) | 0 alert, 0 request ra ngoài, 0 vi phạm CSP, cây Chrome chỉ còn `https:` |

## Đã kiểm — đang ổn

- **Manifest:** quyền `storage, unlimitedStorage, contextMenus, alarms, clipboardWrite, offscreen, bookmarks, downloads`,
  `host_permissions` `https://*.supabase.co/*`, `optional_permissions` rỗng — **y như 2.4.0**; không khóa mới.
- **Mã mới (`git diff 19463d3.. -- src`):** không `v-html` / `innerHTML` / `eval` / `new Function` / `localStorage` /
  `Math.random` / `console.log`; không `fetch` mới (mọi lời gọi mạng đi qua supabase-js tới đúng host đã ghim).
- **Mật mã:** ECDH P-256 (WebCrypto kiểm điểm trên đường cong khi `importKey`), cặp khóa tạm + IV mới mỗi file, HKDF-SHA256,
  AES-256-GCM có AAD theo phiên bản; khóa bí mật bọc bằng Argon2id (tham số **cố định**, file đòi tham số khác bị từ chối trước
  khi chạy); bản thô của khóa được `fill(0)`. `sitePassword.ts` và `textCrypto.ts` **không bị đụng** (6 vector v1 + định dạng
  `bbqaes:1:` nguyên).
- **Client tạm (SEC15):** `persistSession: false`, khóa kho riêng, không tự làm mới token → không ghi `chrome.storage`, service
  worker không thấy; dùng đúng URL + khóa anon của client chính.
- **Chuỗi cung ứng:** `npm audit` **0** (kể cả công cụ build — lần đầu từ 2.4.0), `npm audit --omit=dev` 0, `npm audit
  signatures` hợp lệ; mọi gói nâng đều ≥ 7 ngày tuổi (`--before=2026-12-16`); không lên `vue-router` 5 (kéo ~32 gói công cụ vào
  phụ thuộc chính) / TypeScript 7; action CI ghim theo commit SHA đã đối chiếu với GitHub API (commit có chữ ký).
- **`dist/` bản `build:store`:** 45 file; host xuất hiện: `w3.org` (namespace), `github.com` / `vuejs.org` / `prosemirror.net`
  (chữ trong thông báo lỗi), host Supabase đã ghim, `http://localhost:9999` (hằng số mặc định của auth-js, có từ 2.4.0, không
  dùng); không `eval`, không source map.

## Còn mở (không chặn 2.5.0)

SEC-16 (mã khôi phục 2FA đầy đủ — API Supabase còn `@experimental`, chờ Sir xem dashboard; 2.5.0 mới có bước đệm SEC16a),
SEC-18 (thông tin), SEC-24 (chờ Sir quan sát hộp "Lưu mật khẩu?" của Chrome), SEC-3c (mã hóa toàn kho máy).

## Chưa kiểm được

Supabase thật (đổi mật khẩu / 2FA chạy với GoTrue **giả** theo mã nguồn `supabase/auth`); thư mục Tải xuống thật và file
> vài MB; popup thật trên thanh công cụ; CI thật với action ghim SHA (chưa push); macOS.
