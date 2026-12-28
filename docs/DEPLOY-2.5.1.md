# Hướng dẫn phát hành BBQOne 2.5.1 lên Chrome Web Store

> Bản liền trước: **2.5.0** (đang công khai trên Store từ 2026-12-27). Bản phát hành lần này: **2.5.1**.
> Không có migration Supabase bắt buộc, không deploy lại Edge Function, **không thêm quyền** — Chrome không tạm tắt extension của
> người đang dùng khi cập nhật.

Ký hiệu: **MỚI** = lần này phải thêm / dán lại · **Giữ nguyên** = không cần đụng.

---

## 1. Bản 2.5.1 có gì (để Sir đối chiếu khi điền form)

| Mục | Nội dung |
|---|---|
| Lịch | Ngày âm lịch trong ô tháng (mặc định bật, tắt ở Cài đặt › Lịch); 8 ngày lễ dương lịch của thế giới, chỉ để xem; hộp sự kiện gọn hơn; bấm ngày trống là tạo luôn |
| Ghi chú | ＋ mở dòng tên ngay trong khung soạn, tên bắt buộc; tab gọn hơn |
| Đăng nhập, thư mục bảo mật | Sai mật khẩu thì xóa ô, nhập lại từ đầu; lời báo theo ngôn ngữ đang dùng |
| Header | Chỉ còn logo |
| Không mất chữ | Đóng popup ngay sau khi gõ, mạng rớt, máy chủ lỗi, hai cửa sổ hay hai máy cùng sửa |
| Thư mục bảo mật | Bật bảo mật / đổi mật khẩu không còn ghi đè chữ máy khác vừa viết, không gửi chữ đọc được lên máy chủ, không bỏ rơi ghi chú chưa gửi |
| Bookmark | Khôi phục an toàn: sao lưu trước, thêm xong mới gỡ, bị ngắt thì làm nốt hoặc hoàn lại |

Chi tiết: `README.md` › *What changed in 2.5.1*. Manifest chỉ đổi số phiên bản.

---

## 2. Đưa code lên GitHub

Chỉ chạy khi Sir quyết định phát hành. Mã 2.5.1 nằm trên `main` ở máy Sir, **chưa push**.

```powershell
git push origin main
```

Xong thì chờ tab **Actions** xanh hết (`npm audit`, build, toàn bộ test) rồi mới nộp Store.

---

## 3. Build và nén

```powershell
npm ci
```

```powershell
npm run build:store
```

Kiểm `dist/manifest.json` trước khi nén:

- `"version": "2.5.1"`;
- `"permissions"` đúng 8 mục: `storage`, `unlimitedStorage`, `contextMenus`, `alarms`, `clipboardWrite`, `offscreen`, `bookmarks`, `downloads`;
  `"host_permissions"` chỉ `https://*.supabase.co/*`;
- log build có dòng `[bbqone] CSP connect-src ghim: https://…`, `connect-src` là đúng host project của Sir. Thấy chữ `GIỮ` → đã chạy nhầm `npm run build`: **đừng nén**.

```powershell
Compress-Archive -Path dist\* -DestinationPath "$(Get-Date -Format yyMMdd)_final.zip"
```

---

## 4. Kiểm tay trước khi upload

Máy đã tự kiểm phần còn lại, kể cả khi đăng nhập trên máy chủ thật (2026-12-28). Còn những việc này chỉ Sir thử được:

1. **Cập nhật đè lên hồ sơ đang dùng 2.5.0:** thay `dist/` rồi bấm **Reload** ở `chrome://extensions` (không bấm Reload thì phần chạy nền vẫn là bản cũ). Ghi chú, lịch, bookmark còn nguyên; Chrome không
   hỏi quyền mới.
2. **Bộ gõ tiếng Việt** (Unikey…): tạo ghi chú mới, gõ tên có dấu, Enter, gõ tiếp nội dung.
3. **Đóng popup bằng cách bấm ra ngoài** ngay sau khi gõ, mở lại: chữ còn.
4. **Hai máy:** mở BBQOne ở cả hai, bật bảo mật một thư mục ở máy 1 trong lúc máy 2 đang mở ghi chú của nó: máy 2 tự khóa.
5. Nhìn qua lịch tháng ở hai ngôn ngữ, sáng và tối.

---

## 5. Developer Dashboard

<https://chrome.google.com/webstore/devconsole> → BBQOne.

| Tab | Việc |
|---|---|
| Package | **MỚI** — Upload file zip ở mục 3, phải hiện **Version 2.5.1** |
| Store listing — English | **MỚI** — Description: dán lại `docs/chrome-store-detailed-description.txt`. Ảnh: nên chụp lại ảnh Lịch và Ghi chú vì giao diện đã đổi |
| Store listing — Tiếng Việt | **MỚI** — Description: dán lại `docs/chrome-store-detailed-description.vi.txt` |
| Privacy practices | Giữ nguyên hết, không có ô quyền mới. *Remote code*: **No** |
| Distribution | Giữ nguyên |

**Test instructions** (tối đa 500 ký tự):

```text
No account needed.
1. Click the BBQOne icon. On a fresh profile a welcome card appears; press Esc.
2. New in 2.5.1: Calendar shows lunar dates and well-known days. Switch: Settings (gear) > Calendar.
3. Click an empty day, type a name, press Enter: the event is added.
4. Notes tab: click +, type a title, press Enter, type the note.
Everything runs locally. Permissions unchanged from 2.5.0.
```

Save draft → **Submit for review**.

---

## 6. Sau khi được duyệt

1. Trang Store hiện **Version 2.5.1**; máy đang cài tự cập nhật, dữ liệu còn nguyên.
2. **Mọi máy của cùng một tài khoản nên lên 2.5.1** trước khi bật bảo mật hoặc đổi mật khẩu thư mục: bản 2.5.0 vẫn còn lỗi ghi đè chữ máy khác.
3. Nút **Khôi phục** của tab Bookmark dùng lại bình thường (bản 2.5.0 có thể mất bookmark nếu bị ngắt giữa chừng).

## 7. Nếu có lỗi sau khi lên Store

Store không nhận lại số phiên bản cũ → sửa từ `main` rồi phát hành **2.5.2**.
