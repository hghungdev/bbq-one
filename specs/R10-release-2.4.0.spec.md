# R10 — Phát hành 2.4.0 (A2 + A1 + X1 + X2 + X3)

> **Failing test:** `specs/R10-release-2.4.0.test.mjs`. Chức năng mới → tăng số giữa (quy ước ROADMAP-P). Gồm A2 tạo mật
> khẩu cho trang web, A1 mã hóa văn bản, X1 phím tắt, X2 màn chào + trạng thái trống, X3 `_locales` en + vi. Làm **sau khi
> cả năm GREEN**. Chỉ sửa tài liệu + số phiên bản — không đụng `src/`.

## Việc

1. **Phiên bản 2.4.0:** sửa `public/manifest.json` → `npm run sync-version` (package.json) → `npm install
   --package-lock-only` (lock, cả `packages[""]`) → `DESIGN.md` (`version: 2.4.0`). Quyền / host / CSP **không đổi**.
2. **README.md**
   - `**Version:** 2.4.0`; mục lục + mục `## What changed in 2.4.0` (trước 2.3.2), 5 gạch đầu dòng:
     (a) **Site passwords** — một *master password* + tên trang → luôn cùng một mật khẩu mạnh (Argon2id, tất định), mỗi
     trang một mật khẩu, **never stored**; (b) **Text encryption** — **AES-256-GCM**, khóa bằng **Argon2id**, chuỗi
     `bbqaes:1:`, giải được định dạng Base64 `salt ‖ iv ‖ ciphertext` (AES-GCM + PBKDF2-SHA256 150.000 vòng); (c) phím tắt
     **Alt+Shift+O** + Settings › Keyboard shortcuts; (d) *welcome* tips lần đầu + *empty* states có nút hành động;
     (e) `_locales` en / vi — mô tả *Vietnamese* trên Store.
   - Bảng **Features**: thêm dòng `| **Passwords & encryption** | … |` ngay sau dòng **Secure folders** (nói cả *site
     password* tất định lẫn AES-256-GCM + Argon2id; không lưu, không mạng).
   - Bảng **Keyboard shortcuts**: thêm `Alt+Shift+O` (mở BBQOne; đổi ở `chrome://extensions/shortcuts`) và `Ctrl+Enter`
     (tạo mật khẩu / mã hóa / giải mã).
   - Chỗ nào còn mô tả khung chỉ có Calendar · Notes · Bookmarks → thêm mục thứ tư *Passwords & encryption*.
3. **`docs/chrome-store-detailed-description.txt`**
   - Dòng đầu (mô tả ngắn) = đúng `extDescription` tiếng Anh của X3.
   - KEY FEATURES: thêm khối **`PASSWORDS & ENCRYPTION`** ngay sau khối NOTES, hai đoạn: *Site passwords* — gõ một master
     password + tên trang web → luôn ra cùng một mật khẩu mạnh 20 ký tự để dán vào ô đăng ký / đăng nhập; mỗi trang một
     mật khẩu khác; không lưu gì nên không có gì để lộ hay đồng bộ. *Text encryption* — mã hóa / giải mã chữ bằng mật
     khẩu, AES-256-GCM, khóa bằng Argon2id. Cả hai chạy trên máy; quên master password là không tạo lại / giải được.
   - DESIGN: thanh bên có 4 mục; nhắc phím tắt Alt+Shift+O.
   - **WHAT'S NEW IN 2.4.0** — đúng 5 dòng bắt đầu bằng `New: ` (site passwords · text encryption · phím tắt · welcome +
     empty states · Vietnamese listing), rồi `Earlier (2.1 – 2.3.2):` giữ **mọi** dòng cũ (hai dòng 2.3.2 đứng đầu phần
     Earlier, nguyên văn). Không còn tiêu đề `WHAT'S NEW IN 2.3.2`.
   - GETTING STARTED: bước 2 thêm mục thứ tư; thêm một bước phím tắt.
4. **`docs/chrome-store-detailed-description.vi.txt`** (mới) — bản tiếng Việt **đầy đủ** của file trên, cùng thứ tự khối;
   tiêu đề khối viết hoa tiếng Việt: `TÍNH NĂNG CHÍNH`, `RIÊNG TƯ TRƯỚC HẾT`, `CÓ GÌ MỚI TRONG 2.4.0`, `CHÍNH SÁCH RIÊNG
   TƯ`, `HỖ TRỢ`, `BẮT ĐẦU`; dòng đầu = `extDescription` tiếng Việt của X3. Văn phong tự nhiên, xưng "bạn"; giữ nguyên tên
   riêng / thuật ngữ (BBQOne, AES-256-GCM, Argon2id, PBKDF2, Supabase, Row Level Security, Google Calendar, `bbq`).
5. **`docs/CHROME-STORE-LISTING.md`**: Short Description = `extDescription` (en) + dòng tiếng Việt; "Release 2.4.0
   (highlights)" trước 2.3.2; mục **Language** ghi English + Vietnamese và trỏ tới file `.vi.txt`.
6. **`docs/CHROME-STORE-PERMISSIONS.md`**: `**v2.4.0**` + một câu: 2.4.0 thêm khóa manifest `commands` (phím tắt) và
   `default_locale` — **không phải quyền**, không cảnh báo khi cài / cập nhật; công cụ mật khẩu + mã hóa chạy bằng
   WebCrypto và thư viện JS đóng gói sẵn (`@noble/hashes`), không tải mã từ xa, không dùng mạng. Mục **Remote Code** giữ
   kết luận "không".
7. **`docs/privacy-policy.html`**: trong "Local-first architecture" (cạnh đoạn *Address bar search*) thêm một `<p>` mở đầu
   bằng `<strong>Password and encryption tools.</strong>` — master password, mật khẩu tạo ra, chữ và mật khẩu mã hóa chỉ
   được xử lý trong bộ nhớ của trang extension: **never stored**, **never sent** / synced; đóng công cụ là mất. Dòng
   "applies to extension version 2.1.0 and later" giữ nguyên.
8. **`SECURITY.md`** — hai mục mới (tiếng Việt như phần còn lại của file):
   - `## Công cụ mã hóa văn bản (A1, 2.4.0)`: định dạng `bbqaes:1:` (base64url của `salt(16) ‖ iv(12) ‖ ciphertext ‖
     tag`), Argon2id 64 MiB · 3 lượt · 1 luồng, AAD `bbqaes:1`, định dạng tương thích chỉ đọc (PBKDF2-SHA256 150.000
     vòng); không lưu / không log; giới hạn: mật khẩu yếu vẫn đoán được, không chống máy đã nhiễm mã độc, chuỗi mã hóa
     không giấu độ dài văn bản.
   - `## Mật khẩu trang web (A2, 2.4.0)`: **đặc tả đầy đủ thuật toán phiên bản 1** chép từ
     `specs/A2-site-password.spec.md` (chuẩn hóa; `context` = `JSON.stringify(['bbqone-site-password', 1, …])`; salt
     SHA-256; Argon2id 64 MiB · 3 lượt · 64 byte; ánh xạ số nguyên big-endian (BigInt); 4 bộ ký tự, ghi rõ bộ ký hiệu
     `!@#$%&*?-_=+`); dòng **"ĐÓNG BĂNG — đổi là mật khẩu người dùng đổi theo"**; mô hình đe dọa: lộ mật khẩu một trang →
     kẻ tấn công đoán offline mật khẩu gốc (mỗi lần đoán 64 MiB), mật khẩu gốc yếu thì mọi trang yếu, không lưu thiết lập
     từng trang, không chống máy nhiễm mã độc.
9. **`DESIGN.md`**: sơ đồ khung / bảng mục → thanh dọc 4 mục (Passwords & encryption), nhắc `components/tools/AesTool.vue`,
   `tools/SitePasswordPanel.vue`, `ui/EmptyState.vue`, `ui/WelcomeCard.vue`.

## Đổi assertion có chủ đích

`R9.1–R9.3`: phiên bản **hiện tại ≥ 2.3.2** theo manifest; phần lịch sử 2.3.2 kiểm như cũ nhưng hai dòng 2.3.2 nay nằm
trong phần `Earlier (2.1 – 2.3.2):` của WHAT'S NEW (Writer đã sửa `specs/R9-release-2.3.2.test.mjs` trong commit docs của
R10).

## Thứ tự (Sir)

Không migration Supabase. `npm run build` bằng `.env` thật → kiểm tay theo "Kiểm tay 2.4.0" trong ROADMAP-X → nén `dist/`
→ upload **2.4.0**. Trong Developer Dashboard: dán mô tả tiếng Anh; chọn ngôn ngữ **Vietnamese** → dán
`chrome-store-detailed-description.vi.txt`; ô quyền không đổi. Cập nhật 2.3.2 → 2.4.0 không làm Chrome tạm tắt extension.
