# Hướng dẫn phát hành BBQOne 2.5.0 lên Chrome Web Store

> Bản liền trước: **2.4.0** (nộp ngày 2026-12-23, đã xuất bản công khai ngày 2026-12-24). Bản phát hành lần này: **2.5.0**.
> Không có migration Supabase, không deploy lại Edge Function, **không thêm quyền** — Chrome không tạm tắt extension của người
> đang dùng khi cập nhật.

Ký hiệu trong file này: **MỚI** = lần này phải thêm / dán lại · **Giữ nguyên** = không cần đụng.

---

## 1. Bản 2.5.0 có gì (để Sir đối chiếu khi điền form)

| Mục | Nội dung |
|---|---|
| File sao lưu mã hóa (tùy chọn, **mặc định tắt**) | Cài đặt › Sao lưu › "Đặt mật khẩu để mã hóa…". ECDH P-256 + HKDF-SHA256 + AES-256-GCM, khóa bí mật bọc bằng Argon2id (64 MiB · 3 lượt). Tự sao lưu không hỏi mật khẩu; khôi phục chỉ cần file + mật khẩu; file chữ thường cũ vẫn khôi phục được. Quên mật khẩu = không mở được file. Đổi mật khẩu thay cả cặp khóa: file cũ vẫn mở bằng mật khẩu cũ |
| Ngôn ngữ mặc định | Chưa chọn ngôn ngữ bằng nút ngôn ngữ trên thanh trên → theo trình duyệt: Chrome dùng tiếng Việt hoặc có tiếng Việt trong danh sách ngôn ngữ ưu tiên thì mở bằng tiếng Việt, còn lại tiếng Anh. Áp cho cả người đang dùng lẫn người cài mới; đã chọn thì giữ nguyên. Không dò IP, không gọi mạng |
| Nút ngôn ngữ | Chữ VI / EN trên thanh trên, giữa nút sáng / tối và Cài đặt; bấm mở menu có cờ để chọn Tiếng Việt / English. Mục Language trong Cài đặt đã bỏ; `<html lang>` theo ngôn ngữ đang dùng |
| Đổi mật khẩu tài khoản | Gõ sai mật khẩu hiện tại hoặc sai mã 6 số vẫn giữ phiên đăng nhập; đổi xong có dòng xác nhận, các máy khác bị đăng xuất |
| Xác thực 2 bước | Khi bật phải tick xác nhận đã lưu chuỗi bí mật thì nút Xác nhận mới bấm được |
| Giải mã (Mật khẩu & mã hóa) | Chuỗi của công cụ tham khảo (trang AES của W3Schools) xuất Base64 bỏ dấu `=` đệm nay giải được — bản 2.4.0 từ chối phần lớn các chuỗi này trước khi thử mật khẩu. Định dạng `bbqaes:1:` không đổi |
| Sửa nhỏ | Màn chào không hiện nhầm khi máy đã có dữ liệu; gõ độ dài mật khẩu không thoáng hiện lỗi; dấu "đã chép" biến mất khi nội dung đổi |
| Bảo trì | `vue-tsc` 3 → `npm audit` về 0 kể cả công cụ build, CI chặn từ mức vừa; Tiptap 3.35.2; `vue-router` 4.6.5; action CI ghim theo commit SHA; Dependabot bỏ qua các bản lớn đã quyết không nâng |

Mục Sao lưu chỉ hiện khi **chưa đăng nhập** (như bản 2.4.0). Manifest chỉ đổi số phiên bản: không thêm quyền, không thêm khóa.

---

## 2. Build gói phát hành

Làm trên máy có file `.env` thật (2 biến `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`). Mã 2.5.0 nằm trên `main` (nhánh
`feat/2.5.0` đã gộp vào `main` và push ngày 2026-12-24 — xem mục 4).

```powershell
git checkout main
```

```powershell
npm ci
```

`npm ci` lần này là **bắt buộc**: 2.5.0 đổi phiên bản Tiptap, `vue-router` và `vue-tsc`. Bỏ qua bước này thì gói build ra
vẫn mang thư viện cũ.

```powershell
npm run build:store
```

Lệnh này dừng với lỗi nếu CSP chưa ghim được vào host Supabase của Sir (`VITE_SUPABASE_URL` trong `.env` sai hoặc trống). Khi đó
`dist/` cũ **bị xóa** để không nén nhầm — sửa `.env` rồi chạy lại.

Kiểm trước khi nén (mở `dist/manifest.json`):

- `"version": "2.5.0"`
- `"permissions"` vẫn đúng 8 mục: `storage`, `unlimitedStorage`, `contextMenus`, `alarms`, `clipboardWrite`, `offscreen`,
  `bookmarks`, `downloads`; `"host_permissions"` vẫn chỉ `https://*.supabase.co/*`
- vẫn có khối `"commands"` với `Alt+Shift+O`, `"default_locale": "en"`, thư mục `dist/_locales/en` và `dist/_locales/vi`
- log build có dòng `[bbqone] CSP connect-src ghim: https://…` và `connect-src` trong `dist/manifest.json` là **đúng host
  project** của Sir, không còn `*.supabase.co` (`host_permissions` thì vẫn có). Thấy chữ `GIỮ` → đã chạy nhầm `npm run build`:
  **đừng nén**, chạy lại `npm run build:store`

Nén **nội dung** thư mục `dist` (file `manifest.json` phải nằm ở gốc file zip, không nằm trong thư mục con). Lệnh dưới tự đặt
tên theo ngày hôm nay, dạng `<yymmdd>_final.zip`; nếu báo file đã có thì đổi tên file cũ trước rồi chạy lại:

```powershell
Compress-Archive -Path dist\* -DestinationPath "$(Get-Date -Format yyMMdd)_final.zip"
```

---

## 3. Kiểm tay trước khi upload

Nạp `dist/` vào Chrome (`chrome://extensions` → Developer mode → Load unpacked) rồi thử các mục máy chưa kiểm thay được:

1. **Cập nhật đè lên hồ sơ đang dùng 2.4.0** (thay `dist/` của bản đang nạp rồi bấm Reload): ghi chú / lịch / bookmark còn
   nguyên, **không** hiện màn chào, Chrome không hỏi quyền mới.
2. **Đăng nhập + đồng bộ** với tài khoản thật trên đúng gói đã ghim CSP: đăng nhập được, sửa một ghi chú rồi thấy nó ở máy khác.
3. **File sao lưu mã hóa** (ở chế độ không đăng nhập): Cài đặt › Sao lưu → "Đặt mật khẩu để mã hóa…" → gõ mật khẩu từ 10 ký tự
   hai lần, tick ô xác nhận, Lưu → "Sao lưu ngay". Mở file trong Tải xuống bằng Notepad: thấy `"format":2`, không đọc được nội dung
   ghi chú. Bấm "Khôi phục từ file…" (popup sẽ mở BBQOne trong một tab — bấm lại nút đó ở tab), chọn file vừa lưu: gõ **sai** mật
   khẩu → báo lỗi và cho gõ lại; gõ **đúng** → hiện bản xem trước → xác nhận → dữ liệu trở lại đủ.
4. **Đổi mật khẩu tài khoản trên Supabase thật:** gõ sai mật khẩu hiện tại → báo lỗi, vẫn đăng nhập. Nếu tài khoản bật 2FA: gõ sai
   mã 6 số → báo lỗi, vẫn đăng nhập. Đổi đúng → thấy dòng xác nhận; máy khác bị đăng xuất khi access token của nó hết hạn (mặc
   định trong vòng 1 giờ).
5. **Bật 2FA:** chưa tick ô "Tôi đã lưu chuỗi bí mật…" thì nút Xác nhận mờ; tick rồi mới bấm được. Bấm Hủy rồi bật lại → ô tick
   trống lại.
6. **Ngôn ngữ mặc định:** Chrome đang để tiếng Việt (hoặc có tiếng Việt trong `chrome://settings/languages`) + hồ sơ chưa từng
   chọn ngôn ngữ → BBQOne hiện tiếng Việt. Đổi sang English bằng nút ngôn ngữ trên thanh trên
   (chữ VI / EN, bấm mở menu có cờ) → đóng, mở lại vẫn English.
7. **Giải mã chuỗi của công cụ tham khảo** (lỗi Sir báo trên 2.4.0): mã hóa một đoạn chữ ở
   <https://www.w3schools.com/tools/tool_aes_encrypt.php>, dán chuỗi kết quả vào Mật khẩu & mã hóa › **Giải mã** cùng đúng mật
   khẩu đó → ra chữ gốc, kể cả khi chuỗi không kết thúc bằng dấu `=`. Bản 2.4.0 báo "This is not text encrypted by this tool".

---

## 4. Đưa code + chính sách riêng tư lên GitHub trước khi nộp

Trang chính sách riêng tư mà Store trỏ tới (<https://hghungdev.github.io/bbq-one/privacy-policy.html>) lấy từ
`docs/privacy-policy.html` trên GitHub. Bản 2.5.0 thêm câu về mã hóa file sao lưu vào đoạn **"Backup files."** → cần có trên
nhánh `main` **trước** khi bấm Submit, để người duyệt đọc đúng bản mới.

**Đã xong ngày 2026-12-24** (2.4.0 đã xuất bản, Sir bảo push): `feat/2.5.0` đã gộp `--ff-only` vào `main` và `main` đã push lên
`origin`. Đã kiểm sau khi push:

1. Link chính sách đã có chữ `encrypt backup files`.
2. Tab **Actions** xanh hết (`npm audit`, build, toàn bộ test) — lần đầu CI trên `main` chạy với action ghim theo commit SHA và
   chặn lỗ hổng công cụ build từ mức vừa.
3. Dependabot đã tự đóng cả sáu PR cũ **#10 – #15**, gồm ba bản lớn đã quyết không nâng: **#11** (nhóm công cụ build), **#12**
   (`@types/node` 26), **#15** (`vue-router` 5) — Sir không phải đóng tay. Nó mở bốn PR bản nhỏ mới **#16 – #19**: **chưa gộp** —
   Sir chốt gộp #17 – #19 sau khi nộp 2.5.0, để `main` vẫn đúng là mã của gói đã upload; #16 chờ spec riêng (kết quả thử từng PR:
   `specs/ROADMAP-Y.md` › Còn mở).

Nếu còn sửa gì trước khi nộp: commit trên `main` → `git push origin main` (chỉ khi Sir bảo push) → chờ Actions xanh → làm lại
mục 2 (build + nén lại) và mục 3.

---

## 5. Developer Dashboard — điền gì ở từng tab

Vào <https://chrome.google.com/webstore/devconsole> → BBQOne.

### 5.1. Package

- **MỚI** — Upload new package → chọn file zip ở bước 2. Dashboard phải hiện **Version 2.5.0**.

### 5.2. Store listing — tiếng Anh (mặc định)

| Ô | Việc | Lấy từ đâu |
|---|---|---|
| Description | **MỚI** — xóa hết, dán lại toàn bộ | `docs/chrome-store-detailed-description.txt` |
| Mô tả ngắn (Summary) | Không gõ tay — Store tự lấy từ gói (`_locales/en`), không đổi | — |
| Category | Giữ nguyên: Productivity | — |
| Ảnh chụp, ảnh quảng bá, icon | Giữ nguyên | — |

### 5.3. Store listing — tiếng Việt

1. Chọn **Vietnamese – Tiếng Việt** ở ô ngôn ngữ.
2. **MỚI** — Description → xóa hết, dán lại toàn bộ `docs/chrome-store-detailed-description.vi.txt`.
3. Ảnh: giữ nguyên.

### 5.4. Privacy practices

Văn bản dán sẵn nằm trong `docs/CHROME-STORE-PERMISSIONS.md` — mỗi khối ```` ```text ```` ứng với một ô của form.

| Ô | Việc |
|---|---|
| Justification — `downloads` | **MỚI** — dán lại (đã thêm: file sao lưu mã hóa được bằng mật khẩu của người dùng) |
| Justification — `storage` | **MỚI** — dán lại (đã thêm: cấu hình mã hóa sao lưu — khóa công khai + khóa bí mật đã bọc bằng mật khẩu) |
| Single purpose description | Giữ nguyên |
| Justification — `unlimitedStorage`, `contextMenus`, `alarms`, `clipboardWrite`, `offscreen`, `bookmarks`, host `*.supabase.co` | Giữ nguyên |
| Are you using remote code? | Giữ nguyên: **No** |
| Data usage (các ô tick loại dữ liệu) | Giữ nguyên — mã hóa file sao lưu chạy trên máy, không gửi gì đi |
| Privacy policy URL | Giữ nguyên |

Nếu Dashboard **không** hiện thêm ô quyền nào mới thì đúng — 2.5.0 không thêm quyền.

### 5.5. Test instructions (tùy chọn, nên điền để duyệt nhanh)
> Ô này giới hạn **500 ký tự** — đừng thêm chữ.

Dán đoạn sau:

```text
No account needed.
1. Click the BBQOne icon. On a fresh profile a welcome card appears; press Esc.
2. New in 2.5.0: Settings (gear icon) > Backup > "Set a password to encrypt…". Enter a 10+ character password twice, tick the box, Save.
3. Click "Back up now": the file in Downloads is encrypted (JSON with "format": 2).
4. "Restore from file…" asks for that password, then shows a preview.
Everything runs locally. Permissions unchanged from 2.4.0.
```

### 5.6. Distribution

Giữ nguyên.

### 5.7. Gửi duyệt

Save draft → **Submit for review**. Thời gian duyệt do Google quyết; bản không thêm quyền thường nhanh hơn nhưng không có gì
bảo đảm.

---

## 6. Sau khi được duyệt

1. Trang Store hiện **Version 2.5.0**.
2. Trên máy đang cài từ Store: chờ Chrome tự cập nhật (hoặc `chrome://extensions` → Update) → mở popup: dữ liệu còn nguyên.
3. Nếu Sir bật mã hóa file sao lưu: file đã lưu trước đó **vẫn là chữ thường** — xóa tay các file cũ sau khi đã có file
   mã hóa mới: `bbqone-backup-*.json` và `bbqone-before-restore-*.json` trong `Tải xuống`, `bbqone-auto-*.json` trong
   `Tải xuống/BBQOne` (và bản sao trên OneDrive / Google Drive nếu thư mục đó được đồng bộ).
4. Ai đã khôi phục từ file ở bản 2.3.2 – 2.4.0 thì công tắc "Tự động sao lưu" có thể đã bị tắt — bật lại trong Cài đặt › Sao lưu
   (lỗi đã vá ở Y3).
5. Tùy chọn: bật **"Require current password when updating"** ở Supabase dashboard, nhưng chỉ **sau khi** mọi máy đã lên 2.5.0 —
   bản ≤ 2.4.0 không gửi mật khẩu hiện tại kèm yêu cầu nên sẽ không đổi được mật khẩu nếu bật sớm.

---

## 7. Nếu bị từ chối hoặc phát hiện lỗi

- **Bị hỏi về mã hóa file sao lưu:** trả lời rằng việc mã hóa chạy hoàn toàn trên máy bằng WebCrypto và thư viện đóng gói sẵn,
  chỉ áp cho file người dùng tự lưu, mật khẩu không được lưu hay gửi đi; dẫn `docs/CHROME-STORE-PERMISSIONS.md` (mục `downloads`,
  `storage`) và chính sách riêng tư (đoạn "Backup files.").
- **Bị hỏi về quyền:** quyền và host giữ y như 2.4.0; dán lại khối tương ứng trong `docs/CHROME-STORE-PERMISSIONS.md`.
- **Phát hiện lỗi sau khi lên Store:** Store không nhận lại số phiên bản cũ → sửa từ `main` rồi phát hành **2.5.1**.
- **Định dạng file mã hóa (`format: 2`) từ lúc phát hành là đóng băng:** đổi thuật toán hay tham số sẽ làm file người dùng đã lưu
  không mở được. Muốn đổi phải làm thành định dạng mới và vẫn đọc được `format: 2`.
- **Người dùng quên mật khẩu file sao lưu:** không có cách mở file đó. Dữ liệu đang có trong BBQOne không bị ảnh hưởng — tắt mã
  hóa (không cần mật khẩu) rồi đặt mật khẩu mới và sao lưu lại.
- **File mã hóa mở ở bản ≤ 2.4.0** sẽ báo "File được tạo từ bản BBQOne mới hơn" — cập nhật lên 2.5.0 rồi khôi phục.

---

## 8. Việc để bản sau — không chặn 2.5.0

- **SEC16** — mã khôi phục 2FA đầy đủ: chờ tính năng tương ứng của Supabase. Bản 2.5.0 mới chỉ bắt xác nhận đã lưu chuỗi bí mật.
- Nâng TypeScript 7, vite 8, `@crxjs/vite-plugin` 3: làm thành đợt riêng vì `vue-tsc` và bộ test phải sửa theo.
- Các chức năng mới: xem `specs/ROADMAP-X.md`.
