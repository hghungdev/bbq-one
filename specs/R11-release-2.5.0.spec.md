# R11 — Phát hành 2.5.0 "bảo mật + nâng công cụ build": phiên bản, README, mô tả Store (en + vi), PERMISSIONS, DESIGN, hướng dẫn phát hành

> **Failing test:** `specs/R11-release-2.5.0.test.mjs`. Làm **sau cùng** của `specs/ROADMAP-Y.md` (sau T5, SEC17, T6, T7, Y1,
> SEC15, SEC15b, S3, Y2, SEC16a). Chỉ tài liệu + số phiên bản — **không sửa `src/`** (trừ hai dòng i18n ở mục G). Quyền không đổi → cập nhật 2.4.0 → 2.5.0
> không làm Chrome tạm tắt extension. Không migration.

## 2.5.0 gồm gì (nguồn cho mọi đoạn văn bên dưới — viết đúng, không thêm bớt tính năng)

| Người dùng thấy | Spec |
|---|---|
| **File sao lưu mã hóa bằng mật khẩu (tùy chọn, mặc định tắt):** Cài đặt › Sao lưu › "Set a password to encrypt…". ECDH P-256 + HKDF-SHA256 + AES-256-GCM, khóa bí mật bọc bằng Argon2id (64 MiB · 3 lượt). Tự sao lưu không hỏi mật khẩu; khôi phục chỉ cần file + mật khẩu; file chữ thường cũ vẫn khôi phục được; quên mật khẩu = không mở được; đổi mật khẩu thay cả cặp khóa | S3, Y2 |
| **Đổi mật khẩu tài khoản không còn làm tụt phiên:** gõ sai mật khẩu hiện tại / sai mã 6 số vẫn đăng nhập; đổi xong có dòng xác nhận; đổi xong các máy khác bị đăng xuất | SEC15, SEC15b, Y2 |
| **Bật 2FA phải xác nhận đã lưu chuỗi bí mật** | SEC16a |
| Sửa nhỏ: màn chào không hiện nhầm khi máy đã có dữ liệu; gõ độ dài mật khẩu không còn thoáng hiện lỗi; dấu "đã chép" biến mất khi nội dung đổi | Y1 |
| Bảo trì (không vào gói người dùng trừ Tiptap / vue-router): `vue-tsc` 3 → `npm audit` 0 kể cả công cụ build, CI chặn từ mức vừa; Tiptap 3.35.2; `vue-router` 4.6.5; action CI ghim theo commit SHA; Dependabot bỏ qua các bản lớn đã quyết không nâng | T5, T6, T7, SEC17 |

## Sửa

### A. Số phiên bản

`public/manifest.json` › `"version": "2.5.0"` → `npm run sync-version` (chép sang `package.json`) → sửa tay hai dòng `version` ở
đầu `package-lock.json` (`version` gốc và `packages[""].version`) thành `2.5.0` — **không** chạy `npm install` (lock không được
đổi dòng nào khác). `DESIGN.md` dòng `version: 2.5.0`.

### B. `README.md`

1. `**Version:** 2.5.0`.
2. Mục lục: thêm `- [What changed in 2.5.0](#what-changed-in-250)` **trước** dòng 2.4.0.
3. Thêm mục `## What changed in 2.5.0` **trước** `## What changed in 2.4.0`, mở đầu bằng một câu tóm tắt có "No new permission, no
   database migration.", rồi 5 gạch đầu dòng theo bảng trên (in đậm tên mục; nêu thuật toán `ECDH P-256`, `AES-256-GCM`,
   `Argon2id`; nêu rõ "optional" / "off by default", "forget the password … cannot be opened", "old plain-text files still
   restore"; nêu `npm audit` 0 và "pinned to commit SHAs"; mỗi gạch dẫn tên file spec như mục 2.4.0 đang làm).
4. Bảng Features: dòng nói về sao lưu ra file (tìm dòng có "Back up now" / "backup file") thêm ý mã hóa tùy chọn bằng mật khẩu.

### C. `docs/chrome-store-detailed-description.txt` (en)

1. Đoạn giới thiệu sao lưu (dòng "Without an account, everything lives in this browser — click \"Back up now\" …"): thêm một câu ngay trong dòng đó
   rằng backup file có thể được mã hóa bằng mật khẩu (dòng phải có đủ ba cụm `backup file`, `encrypt`, `password`).
2. Thay tiêu đề `WHAT'S NEW IN 2.4.0` bằng `WHAT'S NEW IN 2.5.0` và đặt **đúng 5 dòng** sau ngay dưới đường kẻ:

   ```text
   New: Optional password encryption for backup files — set a backup password in Settings; restoring needs only the file and that password
   Fix: Changing your account password no longer signs you out when the 6-digit code is mistyped or the connection drops, and it now confirms when done
   Safer: Turning on two-step verification asks you to confirm that you saved the secret
   Fix: The welcome card no longer shows when you already have data; the password length box no longer flashes an error while typing
   Security: Editor, router and build tools updated; automated checks are pinned and now block medium-severity issues too
   ```

3. Dòng `Earlier (2.1 – 2.3.2):` đổi thành `Earlier (2.1 – 2.4.0):`; **6 dòng `New:` của 2.4.0 chuyển xuống ngay dưới dòng đó**,
   giữ nguyên từng chữ, theo sau là toàn bộ các dòng cũ giữ nguyên từng chữ.
4. Dòng đầu file (mô tả ngắn = `extDescription`) không đổi.

### D. `docs/chrome-store-detailed-description.vi.txt`

Như C bằng tiếng Việt: tiêu đề `CÓ GÌ MỚI TRONG 2.5.0`, 5 dòng mới (bắt đầu bằng `Mới:` / `Sửa:` / `An toàn hơn:` / `Sửa:` /
`Bảo mật:` — dịch sát 5 dòng tiếng Anh), `Trước đó (2.1 – 2.4.0):` rồi 6 dòng `Mới:` của 2.4.0 và các dòng cũ giữ nguyên. Dòng giới
thiệu sao lưu ("Khi không dùng tài khoản, mọi thứ nằm trong trình duyệt này — …") thêm câu file sao lưu có thể mã hóa bằng mật khẩu (dòng có đủ
`file sao lưu`, `mã hóa`, `mật khẩu`).

### E. `docs/CHROME-STORE-LISTING.md` + `docs/CHROME-STORE-PERMISSIONS.md`

- Listing: thêm đoạn `**Release 2.5.0 (highlights):** …` (3–4 câu theo bảng trên, kết bằng "No new permission.") **trước** đoạn
  2.4.0.
- Permissions: `**v2.5.0**` ở chỗ đang ghi `**v2.4.0**`; mục `### \`downloads\``: thêm rằng file sao lưu có thể được mã hóa bằng mật khẩu
  của người dùng (BBQOne không lưu mật khẩu đó); mục `### \`storage\``: thêm rằng lưu cấu hình mã hóa sao lưu (khóa công khai + khóa bí mật
  đã bọc bằng mật khẩu); ghi rõ 2.5.0 **không thêm quyền nào** và không thêm khóa manifest nào.

### F. `docs/DEPLOY-2.5.0.md` (file mới — theo đúng bố cục 8 mục của `docs/DEPLOY-2.4.0.md`, tiếng Việt, gọi người đọc là "Sir")

1. **Bản 2.5.0 có gì** — bảng trên, dạng để đối chiếu khi điền form.
2. **Build gói phát hành** — `npm ci` rồi `npm run build:store` (mỗi lệnh một khối ` ```powershell `); kiểm
   `dist/manifest.json` là 2.5.0, CSP `connect-src` ghim đúng host project; nén `dist/` thành `<yymmdd>_final.zip`.
3. **Kiểm tay trước khi upload** (những thứ máy không kiểm thay được): (a) nạp đè lên hồ sơ đang dùng 2.4.0 → không hỏi quyền,
   dữ liệu còn nguyên; (b) đăng nhập + đồng bộ trên bản ghim CSP; (c) Cài đặt › Sao lưu: đặt mật khẩu → "Back up now" → mở file
   trong Tải xuống thấy `"format": 2`, không đọc được nội dung → khôi phục file đó ở chế độ không đăng nhập (sai rồi đúng mật
   khẩu); (d) đổi mật khẩu tài khoản trên Supabase thật: gõ sai mật khẩu hiện tại → vẫn đăng nhập; đổi đúng → thấy dòng xác nhận,
   máy khác bị đăng xuất trong vòng 1 giờ; nếu bật 2FA: gõ sai mã → vẫn đăng nhập; (e) bật 2FA: chưa tick "đã lưu chuỗi bí mật"
   thì nút Verify mờ.
4. **Đưa code + chính sách riêng tư lên GitHub trước khi nộp** — gộp `feat/2.5.0` vào `main` (ff) rồi push khi Sir bảo; đóng tay
   PR Dependabot #11, #12, #15 (PR #10, #13 tự đóng); chờ CI xanh (lần đầu chạy với action ghim SHA + audit mức vừa).
5. **Developer Dashboard** — 5.1 Package; 5.2 Store listing en (dán lại `chrome-store-detailed-description.txt`); 5.3 Store
   listing vi; 5.4 Privacy practices: quyền không đổi, chỉ dán lại ô `downloads` + `storage` theo PERMISSIONS; **5.5 Test
   instructions** — ô giới hạn **500 ký tự**, dán đúng khối ` ```text ` dưới đây; 5.6 Distribution giữ nguyên; 5.7 Gửi duyệt.

   ```text
   No account needed.
   1. Click the BBQOne icon. On a fresh profile a welcome card appears; press Esc.
   2. New in 2.5.0: Settings (gear icon) > Backup > "Set a password to encrypt…". Enter a 10+ character password twice, tick the box, Save.
   3. Click "Back up now": the file in Downloads is encrypted (JSON with "format": 2).
   4. "Restore from file…" asks for that password, then shows a preview.
   Everything runs locally. Permissions unchanged from 2.4.0.
   ```

6. **Sau khi được duyệt** — kiểm trang Store hiện 2.5.0; xóa tay các file sao lưu chữ thường cũ nếu đã bật mã hóa; tùy chọn: bật
   "Require current password when updating" ở Supabase dashboard **sau khi** mọi máy đã lên 2.5.0 (bản ≤ 2.4.0 sẽ không đổi được
   mật khẩu nếu bật sớm).
7. **Nếu bị từ chối hoặc phát hiện lỗi** — như bản 2.4.0 (ra bản vá số cuối từ `main`).
8. **Việc để bản sau** — mã khôi phục 2FA đầy đủ (SEC16, chờ Supabase), nâng TypeScript 7 / vite 8 / crxjs 3, các chức năng ở
   `ROADMAP-X.md`.

### G. Một ngoại lệ trong `src/` — câu chữ của ô tick 2FA (SEC16a)

`mfa.savedSecret` đang nói chuỗi bí mật là "cách duy nhất để vào lại", trong khi `mfa.lostPhone` ngay bên dưới nói có thể nhờ quản
trị viên tắt 2FA. Sửa cho khớp (chỉ hai dòng i18n này):

| Khóa | en | vi |
|---|---|---|
| `mfa.savedSecret` | `I have saved the secret somewhere safe — without it, losing my phone means asking the administrator to restore access` | `Tôi đã lưu chuỗi bí mật ở nơi an toàn — không có nó, mất điện thoại là phải nhờ quản trị viên mở lại tài khoản` |

## Test cũ đổi có chủ đích (Writer đã sửa sẵn trong commit `docs(R11)`)

| Test | Trước | Nay |
|---|---|---|
| `R10.1`, `R10.2`, `R10.5`, `R10.6`, `R10.7` | so đúng `2.4.0` ở chỗ ghi "phiên bản hiện tại" | so theo `manifest.version` (≥ 2.4.0); phần lịch sử 2.4.0 giữ nguyên |
| `R6.3`, `R7.3` | đọc 2.000 / 2.200 ký tự đầu của khối WHAT'S NEW | đọc cả khối (5 dòng mới đẩy dòng cũ ra ngoài cửa sổ) |
| `R10.4` | 6 dòng `New:` nằm giữa `WHAT'S NEW IN 2.4.0` và `Earlier (2.1 – 2.3.2):` | từ 2.5.0: 6 dòng đó nằm trong khối `Earlier (2.1 – 2.4.0):`; các cụm từ khóa vẫn phải có trong khối WHAT'S NEW |

## KHÔNG được đổi

`src/` (trừ hai dòng i18n `mfa.savedSecret` ở mục G), `public/_locales`, `public/manifest.json` ngoài dòng `version`; `package-lock.json` ngoài hai dòng `version`;
`docs/privacy-policy.html` (S3 đã thêm câu mã hóa; dòng "applies to extension version 2.1.0 and later" giữ nguyên);
`docs/DEPLOY-2.4.0.md`; mọi file `specs/`.

## Test

| Ca | Kiểm |
|---|---|
| R11.1 | manifest / package.json / lock = 2.5.0; quyền + `host_permissions` + `commands` + `default_locale` y như 2.4.0; lock chỉ khác bản trước ở hai dòng `version` (mọi gói giữ nguyên bản) |
| R11.2 | README: `**Version:** 2.5.0`; mục lục + mục "What changed in 2.5.0" đứng trước 2.4.0, có: encrypt + backup, `ECDH P-256`, `AES-256-GCM`, `Argon2id`, optional / off by default, account password, two-step, `npm audit`, commit SHA, "No new permission"; bảng Features nhắc mã hóa file sao lưu |
| R11.3 | Mô tả Store en: `WHAT'S NEW IN 2.5.0` + đúng 5 dòng quy định trước `Earlier (2.1 – 2.4.0):`; 6 dòng `New:` của 2.4.0 và các dòng cũ còn nguyên trong khối Earlier; không còn tiêu đề `WHAT'S NEW IN 2.4.0`; dòng đầu = `extDescription`; KEY FEATURES nhắc mã hóa sao lưu; tổng độ dài ≤ 16.000 ký tự |
| R11.4 | Mô tả Store vi: `CÓ GÌ MỚI TRONG 2.5.0`, 5 dòng mới trước `Trước đó (2.1 – 2.4.0):`, 6 dòng `Mới:` của 2.4.0 còn; nhắc "mã hóa" file sao lưu; ≤ 16.000 ký tự |
| R11.5 | Listing: `Release 2.5.0 (highlights)` trước 2.4.0, có "No new permission"; Permissions: `**v2.5.0**`, ô `downloads` + `storage` nhắc mã hóa, nói không thêm quyền |
| R11.6 | `docs/DEPLOY-2.5.0.md`: đủ 8 mục `## 1.` … `## 8.`; có khối `npm ci` + `npm run build:store` (không có khối `npm run build` trần); mục 5.5 có khối `text` ≤ 500 ký tự nhắc `2.5.0`, `"format": 2`, `Permissions unchanged`; nhắc đóng PR #11 / #12 / #15, "Require current password", SEC16 |
| R11.8 | `mfa.savedSecret` (en + vi) nhắc quản trị viên, không còn nói "cách duy nhất" |
| R11.7 | `DESIGN.md` `version: 2.5.0`; `SECURITY.md` có mục file sao lưu mã hóa (S3) + đổi mật khẩu trên phiên tạm (SEC15) |

## Nghiệm thu

Test GREEN · mọi harness PASS · `vue-tsc` sạch · `npm run build` OK và `dist/manifest.json` = 2.5.0 · `npm audit` 0 ·
`git diff` của `package-lock.json` đúng 2 dòng. Writer rà từng đoạn văn với code thật trước khi báo Sir.
