# Hướng dẫn phát hành BBQOne 2.4.0 lên Chrome Web Store

> Bản đang chạy trên Store: **2.3.2**. Bản phát hành lần này: **2.4.0**.
> Không có migration Supabase, không deploy lại Edge Function, **không thêm quyền** — Chrome không tạm tắt extension của người
> đang dùng khi cập nhật.

Ký hiệu trong file này: **MỚI** = lần này phải thêm / dán lại · **Giữ nguyên** = không cần đụng.

---

## 1. Bản 2.4.0 có gì (để Sir đối chiếu khi điền form)

| Mục | Nội dung |
|---|---|
| Mật khẩu & mã hóa (mục thứ 4, icon ổ khóa) | 4 chế độ: **Ngẫu nhiên** (mặc định) · **Từ mật khẩu gốc** · **Mã hóa** · **Giải mã** (AES-256-GCM + Argon2id). Chạy trên máy, không mạng, không lưu gì |
| Phím tắt | `Alt+Shift+O` mở BBQOne; Cài đặt › Phím tắt |
| Người mới | Màn chào một lần + các cột trống có nút cho bước tiếp theo |
| Tiếng Việt trên Store | `_locales/en` + `_locales/vi`: mô tả ngắn theo ngôn ngữ Chrome |
| Công cụ build | vite 6.4.6 + `node-html-parser` 9 (vá lỗ hổng; gói gửi người dùng không đổi) |

Manifest thêm hai **khóa** — `commands` (phím tắt) và `default_locale` — cả hai **không phải quyền**.

---

## 2. Build gói phát hành

Làm trên máy có file `.env` thật (2 biến `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`).

```powershell
git checkout main
```

```powershell
npm ci
```

`npm ci` lần này là **bắt buộc**: 2.4.0 thêm thư viện `@noble/hashes` và đổi phiên bản công cụ build. Bỏ qua bước này thì
build lỗi hoặc ra gói thiếu thư viện.

```powershell
npm run build:store
```

Lệnh này dừng với lỗi nếu CSP chưa ghim được vào host Supabase của Sir (`VITE_SUPABASE_URL` trong `.env` sai hoặc trống). Khi đó
`dist/` nếu có là **bản build cũ** — sửa `.env`, chạy lại, đừng nén.

Kiểm trước khi nén (mở `dist/manifest.json`):

- `"version": "2.4.0"`
- `"default_locale": "en"` và `"description": "__MSG_extDescription__"`
- có khối `"commands"` với `Alt+Shift+O`
- `"permissions"` vẫn đúng 8 mục: `storage`, `unlimitedStorage`, `contextMenus`, `alarms`, `clipboardWrite`, `offscreen`,
  `bookmarks`, `downloads`; `"host_permissions"` vẫn chỉ `https://*.supabase.co/*`
- có thư mục `dist/_locales/en` và `dist/_locales/vi`
- log build có dòng `[bbqone] CSP connect-src ghim: https://…` và `connect-src` trong `dist/manifest.json` là **đúng host
  project** của Sir, không còn `*.supabase.co` (`host_permissions` thì vẫn có). Thấy chữ `GIỮ` → đã chạy nhầm `npm run build`:
  **đừng nén**, chạy lại `npm run build:store`

Nén **nội dung** thư mục `dist` (file `manifest.json` phải nằm ở gốc file zip, không nằm trong thư mục con) — đổi tên file
theo ngày như các lần trước:

```powershell
Compress-Archive -Path dist\* -DestinationPath 261223_final.zip
```

---

## 3. Kiểm tay trước khi upload

Nạp `dist/` vào Chrome (`chrome://extensions` → Developer mode → Load unpacked) rồi thử các mục máy chưa kiểm thay được:

1. **Popup thật** → icon ổ khóa → chế độ **Ngẫu nhiên**: đã có sẵn mật khẩu (đang ẩn) → Sao chép → dán vào ô mật khẩu của một
   trang đăng ký thật. Đợi hơn 60 giây rồi dán lại vào Notepad → chỉ ra một dấu cách. Xem Chrome có hỏi lưu mật khẩu không (chỉ hỏi khi Chrome đang bật lưu mật khẩu).
2. Chế độ **Từ mật khẩu gốc**: gõ mật khẩu gốc → Tạo → Sao chép. Đóng popup, mở lại, gõ y hệt → phải ra **đúng chuỗi cũ**.
3. Bấm **Alt+Shift+O** ở một trang web bất kỳ → popup mở.
4. Gõ mật khẩu gốc có dấu bằng **Unikey / EVKey**, bấm icon con mắt xem có đúng chữ không.
5. **Mã hóa** một đoạn → **Giải mã** lại bằng đúng mật khẩu → ra chữ gốc. (Tùy chọn: mã hóa một chuỗi ở
   <https://www.w3schools.com/tools/tool_aes_encrypt.php> rồi dán vào Giải mã — phần tương thích này mới kiểm bằng chuỗi tự
   dựng theo thông số trang đó công bố.)
6. **Cập nhật đè lên hồ sơ đang dùng 2.3.2** (bấm Reload trên bản đang nạp, hoặc nạp `dist/` mới đè lên): ghi chú / lịch /
   bookmark còn nguyên, **không** hiện màn chào, Chrome không hỏi quyền mới.

---

## 4. Đưa code + chính sách riêng tư lên GitHub trước khi nộp

Trang chính sách riêng tư mà Store trỏ tới (<https://hghungdev.github.io/bbq-one/privacy-policy.html>) lấy từ
`docs/privacy-policy.html` trên GitHub. Bản 2.4.0 thêm đoạn **"Password and encryption tools."** vào đó → cần `git push`
nhánh `main` **trước** khi bấm Submit, để người duyệt đọc đúng bản mới.

Sau khi push: mở link trên, tìm chữ `Password and encryption tools` — thấy là được. Tab **Actions** trên GitHub phải xanh
(các bước: `npm audit`, build, 111 test).

---

## 5. Developer Dashboard — điền gì ở từng tab

Vào <https://chrome.google.com/webstore/devconsole> → BBQOne.

### 5.1. Package

- **MỚI** — Upload new package → chọn file zip ở bước 2. Dashboard phải hiện **Version 2.4.0**.

### 5.2. Store listing — tiếng Anh (mặc định)

| Ô | Việc | Lấy từ đâu |
|---|---|---|
| Description | **MỚI** — xóa hết, dán lại toàn bộ | `docs/chrome-store-detailed-description.txt` |
| Mô tả ngắn (Summary) | Không gõ tay — Store tự lấy từ gói (`_locales/en`) | — |
| Category | Giữ nguyên: Productivity | — |
| Ảnh chụp, ảnh quảng bá, icon | Giữ nguyên (3 ảnh cũ vẫn đúng). Tùy chọn: thêm 1 ảnh mục Mật khẩu & mã hóa, cỡ 1280 × 800 | `design/store/` |

### 5.3. Store listing — **MỚI: tiếng Việt**

Sau khi gói 2.4.0 được upload, tab Store listing có thêm ô chọn ngôn ngữ (vì gói nay có `_locales`).

1. Chọn **Vietnamese – Tiếng Việt**.
2. Description → dán toàn bộ `docs/chrome-store-detailed-description.vi.txt`.
3. Ảnh: để trống cũng được — Store dùng lại ảnh của bản mặc định.

Chưa thấy ô chọn ngôn ngữ thì bấm Save draft rồi tải lại trang.

### 5.4. Privacy practices

Văn bản dán sẵn nằm trong `docs/CHROME-STORE-PERMISSIONS.md` — mỗi khối ```` ```text ```` ứng với một ô của form.

| Ô | Việc |
|---|---|
| **Single purpose description** | **MỚI** — dán lại khối "Single Purpose" (đã thêm câu về công cụ mật khẩu / mã hóa) |
| Justification — `clipboardWrite` | **MỚI** — dán lại (đã thêm nút Sao chép trong Mật khẩu & mã hóa + clipboard tự xóa) |
| Justification — `alarms`, `offscreen` | **MỚI** — dán lại (đã thêm việc xóa clipboard sau 60 giây) |
| Justification — `storage`, `unlimitedStorage`, `contextMenus`, `bookmarks`, `downloads`, host `*.supabase.co` | Giữ nguyên |
| Are you using remote code? | Giữ nguyên: **No** |
| Data usage (các ô tick loại dữ liệu) | Giữ nguyên — công cụ mật khẩu / mã hóa không thu thập, không lưu, không gửi dữ liệu nào |
| Privacy policy URL | Giữ nguyên |

Nếu Dashboard **không** hiện thêm ô quyền nào mới thì đúng — 2.4.0 không thêm quyền.

### 5.5. Test instructions (tùy chọn, nên điền để duyệt nhanh)

Dán đoạn sau:

```text
No account is needed to test.
1. Click the BBQOne toolbar icon. A short welcome card appears on a fresh profile; press Esc or "Get started".
2. New in 2.4.0: click the lock icon on the left rail ("Passwords & encryption").
   - Random: a password is already created (hidden; the eye icon shows it); change the length or character options and it regenerates; Copy copies it, and the clipboard is overwritten after 60 seconds.
   - From master password: type any master password and press Enter; the same input always gives the same password.
   - Encrypt / Decrypt: type text and a password, press Ctrl+Enter.
   These tools run locally, make no network request and store nothing.
3. Alt+Shift+O opens the popup from any tab (Settings > Keyboard shortcuts lists all shortcuts).
Permissions are unchanged from 2.3.2. The new manifest keys "commands" and "default_locale" are not permissions.
```

### 5.6. Distribution

Giữ nguyên.

### 5.7. Gửi duyệt

Save draft → **Submit for review**. Thời gian duyệt do Google quyết; bản không thêm quyền thường nhanh hơn nhưng không có gì
bảo đảm.

---

## 6. Sau khi được duyệt

1. Trang Store hiện **Version 2.4.0**; mục Languages có cả **English** và **Tiếng Việt**.
2. Đổi ngôn ngữ Chrome sang tiếng Việt → trang Store và `chrome://extensions` hiện mô tả tiếng Việt.
3. Trên máy đang cài từ Store: chờ Chrome tự cập nhật (hoặc `chrome://extensions` → Update) → mở popup: dữ liệu còn nguyên,
   có icon ổ khóa thứ 4.
4. **Chưa kiểm được:** với người *cập nhật* từ 2.3.2, Chrome có tự gán `Alt+Shift+O` hay không. Nếu không, Cài đặt › Phím
   tắt sẽ ghi "Chưa gán" và có nút mở trang gán phím của Chrome.

---

## 7. Nếu bị từ chối hoặc phát hiện lỗi

- **Bị hỏi về "password":** trả lời rằng công cụ tạo mật khẩu chạy hoàn toàn trong popup, không đọc trang web, không thu
  thập hay gửi thông tin đăng nhập nào; dẫn `docs/CHROME-STORE-PERMISSIONS.md` (mục Summary for Reviewer) và chính sách riêng
  tư (đoạn "Password and encryption tools.").
- **Bị hỏi về single purpose:** dán lại khối Single Purpose mới; nhấn mạnh mọi thứ nằm trong một popup năng suất cá nhân.
- **Phát hiện lỗi sau khi lên Store:** Store không nhận lại số phiên bản cũ → sửa rồi phát hành **2.4.1**.
- **Thuật toán "Từ mật khẩu gốc" từ lúc phát hành là đóng băng:** đổi bất kỳ chi tiết nào (kể cả hành vi khi không nhập tên
  trang) sẽ làm mật khẩu người dùng đã đăng ký đổi theo. Muốn đổi phải làm thành phiên bản thuật toán 2 chạy song song.

---

## 8. Việc để bản sau (2.5.0) — không chặn 2.4.0

SEC-15, SEC-16, SEC-17; nâng `vue-tsc` 3 (hết 3 cảnh báo mức vừa còn lại của công cụ build); các PR Dependabot đang mở.
Chi tiết: `specs/ROADMAP-X.md`.
