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

## Bổ sung 2026-12-23 — sau khi Sir thêm T4, A4, A5 (2.4.0 chưa phát hành → sửa thẳng tài liệu của 2.4.0)

Mục thứ 4 nay có **bốn chế độ**: **Random** (A4, mặc định) · **From master password** (A2 + A5 — tên trang không còn bắt
buộc) · Encrypt · Decrypt. Sửa mọi chỗ ở các file của mục "Việc" cho khớp; riêng các điểm test kiểm:

1. **`public/_locales/*/messages.json`** (đổi có chủ đích ở X3.3): `extDescription` en = `Local-first notes, bookmarks, calendar, a password generator and AES encryption. Optional cloud sync. Private, works offline.` · vi =
   `Ghi chú, bookmark, lịch, tạo mật khẩu và mã hóa AES ngay trên máy. Đồng bộ tùy chọn. Riêng tư, dùng được khi mất mạng.`. Dòng đầu hai file mô tả Store + Short Description trong listing đổi theo.
2. **README** — "What changed in 2.4.0": **6** gạch đầu dòng, thêm đầu tiên **Random passwords** (*random password* tạo sẵn
   khi mở, độ dài 8–64, 4 bộ ký tự + loại ký tự dễ nhầm + không lặp + ký hiệu khác, `crypto.getRandomValues`, **never
   stored** — phải tự lưu); gạch **From a master password** viết lại: chỉ cần *master password* → luôn cùng một mật khẩu
   mạnh; tên trang / tài khoản / lần đổi là tùy chọn nâng cao để có mật khẩu riêng từng trang; không nhập tên trang thì
   **cùng một mật khẩu ở mọi nơi**. Dòng Features **Passwords & encryption** nói cả ba (random · from a master password ·
   AES-256-GCM + Argon2id). Thêm một dòng: công cụ build đã vá (vite 6.4.6, `node-html-parser` 9 qua `overrides`) —
   không đổi gói gửi người dùng.
3. **Mô tả Store (en)** — khối `PASSWORDS & ENCRYPTION` ba đoạn: *Random passwords* (mở là có sẵn, chọn độ dài / loại ký
   tự, một nút sao chép; không tạo lại được nên hãy lưu — Chrome hỏi lưu khi đăng ký) · *From a master password* (gõ lại là
   ra; tùy chọn thêm tên trang để mỗi trang một mật khẩu; nêu rõ giới hạn như bản trước) · *Text encryption*.
   `WHAT'S NEW IN 2.4.0`: đúng **6** dòng `New: ` — random passwords · passwords from a master password · encrypt /
   decrypt text · Alt+Shift+O · welcome + empty lists · Vietnamese listing. (`T3.8` đã đổi có chủ đích: kiểm trên cả khối
   WHAT'S NEW thay vì 1.500 ký tự đầu → không cần ép ngắn; viết đủ ý.)
4. **Mô tả Store (vi)** — dịch lại các đoạn trên; dùng "mật khẩu ngẫu nhiên" và "mật khẩu gốc".
5. **Privacy policy** — đoạn "Password and encryption tools." nhắc thêm mật khẩu ngẫu nhiên (cũng không lưu, không gửi).
6. **SECURITY.md** — đổi tiêu đề mục A2 thành `## Mật khẩu từ mật khẩu gốc (A2 / A5, 2.4.0)`: ghi tên trang / tài khoản
   **không bắt buộc** (để trống = `''` trong `context`), vector thêm cho tên trang rỗng, và hệ quả (không tên trang →
   một mật khẩu cho mọi nơi). Thêm mục `## Mật khẩu ngẫu nhiên (A4, 2.4.0)`: `crypto.getRandomValues` + **lấy mẫu loại
   bỏ**, mỗi bộ bật ≥ 1 ký tự rồi xáo Fisher–Yates, số bit ước lượng, **không lưu** / không gửi, giới hạn (mật khẩu nằm
   trong clipboard; không tạo lại được). Thêm một dòng ở phần phụ thuộc / CI: T4 (vite 6.4.6, `overrides`
   `node-html-parser` 9; còn 3 lỗi mức vừa của `vue-tsc` 2 chờ 2.5.0).
7. **DESIGN.md** — nhắc thêm `tools/RandomPasswordPanel.vue`, 4 chế độ.
8. **Listing / Permissions** — "Release 2.4.0 (highlights)" + câu trong PERMISSIONS nhắc cả tạo mật khẩu ngẫu nhiên (vẫn
   không quyền mới, không mạng).

**Đổi assertion có chủ đích (Writer đã sửa):** `R10.2–R10.5`, `R10.7` (random + master password, 6 dòng New:, mục
SECURITY mới), `X3.3` (chuỗi mô tả ngắn), `T3.8` (cửa sổ kiểm WHAT'S NEW).
